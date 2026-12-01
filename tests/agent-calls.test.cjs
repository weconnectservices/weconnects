const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function load(file, dependencies, fetchMock, transform = source => source) {
  const source = transform(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', 'fetch', code)(name => {
    if (dependencies[name] !== undefined) return dependencies[name];
    if (name === '@/lib/phone-number') return load('lib/phone-number.ts', {});
    if (name === '@/lib/lead-sheet') return load('lib/lead-sheet.ts', {});
    return require(name);
  }, mod, mod.exports, fetchMock);
  return mod.exports;
}

// A transaction-aware in-memory adapter: the second caller must wait at
// SELECT FOR UPDATE and see the first caller's committed active reservation.
function harness({ approved = true, provider = 'success', limit = 25, suppressed = false, customerNumber = '+12025550123', expectedTo = '+12025550123' } = {}) {
  let active = null, lock = Promise.resolve(), dials = 0, released = 0, configurationErrorAt = 0;
  let credentialUpdatedAt = new Date('2026-01-01T00:00:00Z');
  const queries = [];
  const row = data => ({ rows: data ? [data] : [], rowCount: data ? 1 : 0 });
  const baseQuery = async (sql, args = []) => {
    queries.push({ sql, args });
    if (sql.startsWith('SELECT id FROM agent_calls')) return row(active);
    if (sql.includes("provider_error_code='10010'")) return row(configurationErrorAt >= new Date(args[1]).getTime() ? { found: true } : null);
    if (sql.includes('SELECT a.name,a.daily_call_limit')) return row(approved ? { name: 'Test agent', daily_call_limit: limit, lead_headers: ['Customer Name', 'Phone Number'], lead_rows: [['Test customer', customerNumber]], script_text: 'Test script', credential_id: 'test-credential', credential_updated_at: credentialUpdatedAt, secret_ciphertext: 'encrypted', config: { outboundNumber: '+12025550456', connectionId: 'test-connection' } } : null);
    if (sql.startsWith('SELECT COUNT')) return row({ total: 0 });
    if (sql.startsWith('SELECT 1 FROM do_not_call')) return row(suppressed ? { found: true } : null);
    if (sql.startsWith('INSERT INTO lead_claims')) return row({ lead_number: args[0] });
    if (sql.startsWith('INSERT INTO agent_calls')) { active = { id: args[0], status: 'INITIATED' }; return row(active); }
    if (sql.includes("SET status='FAILED'")) { active = null; if (args[1] === '10010') configurationErrorAt = Date.now(); return row({ updated: true }); }
    return row(null);
  };
  const pool = {
    query: baseQuery,
    connect: async () => {
      let unlock;
      return {
        query: async (sql, args) => {
          if (sql.includes('FOR UPDATE')) {
            const previous = lock;
            lock = new Promise(resolve => { unlock = resolve; });
            await previous;
            return row({ id: args[0] });
          }
          if (sql === 'COMMIT' || sql === 'ROLLBACK') { unlock?.(); unlock = null; return row(null); }
          return baseQuery(sql,args);
        },
        release: () => { released++; },
      };
    },
  };
  const fetchMock = async (url, options) => {
    if (url.includes('/call_control_applications/')) return Response.json({ data: { webhook_event_url: 'https://example.test/webhook' } });
    assert.equal(url, 'https://api.telnyx.com/v2/calls');
    assert(active, 'The active reservation must exist before sending a dial request');
    assert.equal(queries.at(-1).sql.startsWith('UPDATE lead_claims'), true);
    dials++;
    const body = JSON.parse(options.body);
    assert.equal(body.from, '+12025550456');
    assert.equal(body.to, expectedTo);
    assert.equal(JSON.parse(Buffer.from(body.client_state, 'base64')).callId, active.id);
    if (provider === 'timeout') throw new Error('timeout');
    if (provider === 'd13') return Response.json({ errors: [{ code: '10010', detail: 'D13 / 10010: Dialed number is not included in whitelisted countries.' }] }, { status: 403 });
    if (provider === 'rejected') return Response.json({}, { status: 422 });
    return Response.json({ data: { call_control_id: 'provider-id', call_session_id: 'session-id' } });
  };
  const service = load('lib/call-start.ts', { '@/lib/database': { db: async () => pool }, '@/lib/bpo-entitlements': { bpoEntitlements: async () => ({ calls: 1, minutes: 1 }), bpoLeadUsage: async () => ({ calls: 0, minutes: 0 }) }, '@/app/api/admin/credentials/route': { decryptCredential: () => 'test-key' } }, fetchMock);
  return { ...service, dials: () => dials, active: () => active, released: () => released, updateCredential: date => { credentialUpdatedAt = date; } };
}

test('simultaneous agent/controller starts produce only one provider dial', async () => {
  const h = harness();
  const results = await Promise.allSettled([h.startAgentCall('agent-a'), h.startAgentCall('agent-a')]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(h.dials(), 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /already has a live/);
  await assert.rejects(h.startAgentCall('agent-a'), /already has a live/);
  assert.equal(h.released(), 3);
});

test('unapproved, daily-limited and suppressed leads cannot dial', async () => {
  for (const options of [{ approved: false }, { limit: 0 }, { suppressed: true }]) {
    const h = harness(options);
    await assert.rejects(h.startAgentCall('agent-a'));
    assert.equal(h.dials(), 0);
    assert.equal(h.released(), 1);
  }
});

test('uncertain provider response retains the active reservation and blocks retry', async () => {
  const h = harness({ provider: 'timeout' });
  await assert.rejects(h.startAgentCall('agent-a'), /still being confirmed/);
  assert(h.active());
  await assert.rejects(h.startAgentCall('agent-a'), /already has a live/);
  assert.equal(h.dials(), 1);
});

test('explicit provider rejection marks the reservation failed', async () => {
  const h = harness({ provider: 'rejected' });
  await assert.rejects(h.startAgentCall('agent-a'), /HTTP 422/);
  assert.equal(h.active(), null);
});

test('Telnyx D13/10010 is recorded safely and blocks repeat provider attempts', async () => {
  const h = harness({ provider: 'd13' });
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    await assert.rejects(h.startAgentCall('agent-a'), /D13\/10010/);
    await assert.rejects(h.startAgentCall('agent-a'), /automatic retries are paused|authorize the destination/i);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(h.dials(), 1);
  assert.equal(h.active(), null);
  const diagnostic = JSON.stringify(warnings);
  assert.match(diagnostic, /destination_country_not_allowed/);
  assert.match(diagnostic, /\[redacted\]/);
  assert.doesNotMatch(diagnostic, /\+12025550123|\+12025550456|test-key|encrypted|Test customer/);
});

test('phone numbers are strictly normalized with valid UAE and Pakistani numbering plans', () => {
  const { normalizeE164Number } = load('lib/phone-number.ts', {});
  for (const [input, expected] of [
    ['+971 50 123 4567', '+971501234567'],
    ['971501234567', '+971501234567'],
    ['00971501234567', '+971501234567'],
    ['0501234567', '+971501234567'],
    ['03001234567', '+923001234567'],
    ['00923001234567', '+923001234567'],
  ]) assert.equal(normalizeE164Number(input), expected);
  for (const invalid of ['050123456', '+97150123456', '+92923001234567', '97150123456', 'not a phone']) {
    assert.equal(normalizeE164Number(invalid), '');
  }
});

test('normalized UAE spreadsheet values reach the mocked Telnyx request in E.164', async () => {
  for (const customerNumber of ['0501234567', '971501234567', '00971501234567', '+971 50 123 4567']) {
    const h = harness({ customerNumber, expectedTo: '+971501234567' });
    await h.startAgentCall('agent-a');
    assert.equal(h.dials(), 1);
  }
});

test('lead-sheet imports retain 14,494 rows and reject over-limit sheets instead of truncating', () => {
  const { MAX_LEAD_ROWS, readLeadRows } = load('lib/lead-sheet.ts', {});
  const input = [['Phone'], ...Array.from({ length: 14_494 }, (_, index) => [`+971501${String(index).padStart(6, '0')}`])];
  const rows = readLeadRows(input, value => String(value ?? '').trim());
  assert.equal(rows.length, 14_494);
  assert.equal(rows[14_493][0], '+971501014493');
  assert.throws(() => readLeadRows([['Phone'], ...Array.from({ length: MAX_LEAD_ROWS + 1 }, () => ['invalid'])], String), /no more than 20,000/);
});

test('Quick Dial reads the attached Telnyx profile without changing its country permissions', async () => {
  const requests = [];
  const pool = { query: async sql => {
    if (sql.includes('admin_role')) return { rows: [{ id: 'admin-id', admin_role: 'SUPER_ADMIN' }], rowCount: 1 };
    if (sql.includes("FROM ai_credentials WHERE provider='TELNYX'")) return { rows: [{ secret_ciphertext: 'encrypted', config: { webRtcConnectionId: 'sip-connection', outboundNumber: '+12025550123' } }], rowCount: 1 };
    if (sql.includes('SELECT credential_id,expires_at')) return { rows: [], rowCount: 0 };
    return { rows: [], rowCount: 1 };
  } };
  const fetchMock = async (url, options = {}) => {
    requests.push({ url, method: options.method || 'GET' });
    if (url.includes('/phone_numbers?')) return Response.json({ data: [{ id: 'owned-number' }] });
    if (url.includes('/verified_numbers')) return Response.json({ data: [] });
    if (url.includes('/credential_connections/sip-connection')) return Response.json({ data: { active: true, connection_name: 'Test', outbound: { ani_override: '+12025550123', ani_override_type: 'always', outbound_voice_profile_id: 'profile-id' } } });
    if (url.includes('/outbound_voice_profiles/profile-id')) return Response.json({ data: { id: 'profile-id', whitelisted_destinations: ['US'] } });
    if (url.endsWith('/telephony_credentials')) return Response.json({ data: { id: 'credential-id' } });
    if (url.endsWith('/telephony_credentials/credential-id/token')) return Response.json({ data: { token: 'browser-token' } });
    throw new Error(`Unexpected mocked Telnyx request: ${url}`);
  };
  const route = load('app/api/bpo/quick-dial/route.ts', {
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'session' }) }) },
    '@/lib/session': { ADMIN_SESSION_COOKIE: 'admin', readSession: async () => ({ role: 'ADMIN', agentId: 'admin-id' }) },
    '@/lib/database': { db: async () => pool },
    '@/app/api/admin/credentials/route': { decryptCredential: () => 'test-api-key' },
    '@/lib/bpo-entitlements': {},
    '@/lib/bpo-session': {},
  }, fetchMock);
  const response = await route.POST(new Request('http://localhost/api/admin/quick-dial', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'access-token' }),
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).token, 'browser-token');
  assert(requests.some(request => request.url.includes('/outbound_voice_profiles/profile-id')));
  assert.equal(requests.some(request => request.method === 'PATCH' && request.url.includes('/outbound_voice_profiles/')), false);
});

test('BPO dialing readiness normalizes Pakistani and UAE customer numbers consistently', async () => {
  for (const [customerNumber, expectedNumber] of [
    ['03001234567', '+923001234567'],
    ['00923001234567', '+923001234567'],
    ['+971501234567', '+971501234567'],
    ['971501234567', '+971501234567'],
    ['00971501234567', '+971501234567'],
  ]) {
    const pool = {
      query: async sql => {
        if (sql.includes('is_enabled,start_time')) return { rows: [], rowCount: 0 };
        if (sql.includes('FROM bpo_created_agents b JOIN agents a')) {
          return { rows: [{
            id: 'agent-id',
            name: 'Test agent',
            status: 'APPROVED',
            is_active: true,
            dialing_mode: 'MANUAL',
            voice_status: 'ACTIVE',
            voice_workspace_active: true,
            customer_sheet_name: 'customers.csv',
            script_name: 'script.txt',
            lead_headers: ['Customer Name', 'Phone Number'],
            lead_rows: [['Test customer', customerNumber]],
            script_text: 'Collect customer information.',
            outbound_number: '+923001234567',
            has_telnyx: true,
            has_knowledge: true,
            live_call_id: null,
            calls_made: 0,
          }], rowCount: 1 };
        }
        if (sql.startsWith('SELECT lead_number FROM lead_claims')) return { rows: [], rowCount: 0 };
        if (sql.includes('FROM agent_calls c JOIN bpo_created_agents b')) return { rows: [], rowCount: 0 };
        throw new Error(`Unexpected query: ${sql}`);
      },
    };
    const callStart = load('lib/call-start.ts', {
      '@/lib/database': { db: async () => pool },
      '@/lib/bpo-entitlements': {},
      '@/app/api/admin/credentials/route': { decryptCredential: () => 'test-key' },
    });
    const route = load('app/api/bpo/calls/route.ts', {
      '@/lib/bpo-entitlements': {
        bpoEntitlements: async () => ({ calls: 10, minutes: 60 }),
        bpoLeadUsage: async () => ({ calls: 0, minutes: 0 }),
      },
      '@/lib/database': { db: async () => pool },
      '@/lib/bpo-session': { requireApprovedBpo: async () => ({ agentId: 'bpo-id' }) },
      '@/lib/call-start': callStart,
      '@/lib/agent-call-detail': {},
      '@/app/api/admin/credentials/route': { decryptCredential: () => 'test-key' },
    });
    const response = await route.GET(new Request('http://localhost/api/bpo/calls?view=dialing&mode=MANUAL'));
    const result = await response.json();
    assert.equal(result.agents[0].ready, true);
    assert.equal(result.agents[0].next_customer.number, expectedNumber);
  }
});

test('agent start derives identity from session, ignoring a supplied agent ID', async () => {
  let calledAs;
  const route = load('app/api/agent/calls/route.ts', {
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'test-session' }) }) },
    '@/lib/session': { AGENT_SESSION_COOKIE: 'agent', readSession: async () => ({ role: 'AGENT', agentId: 'owner' }) },
    '@/lib/regular-agent': { requireRegularAgent: async () => ({ role: 'AGENT', agentId: 'owner' }) },
    '@/lib/database': {},
    '@/lib/call-start': { startAgentCall: async id => { calledAs = id; return { id: 'call-id' }; }, CallStartError: Error },
    '@/lib/agent-call-detail': {},
  });
  const response = await route.POST(new Request('http://localhost/api/agent/calls', { method: 'POST', body: JSON.stringify({ action: 'start-agent', agentId: 'someone-else' }) }));
  assert.equal(response.status, 201);
  assert.equal(calledAs, 'owner');
});

test('other agents cannot read details, change notes, issue commands or play recordings', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const pool = { query: async (sql, args) => {
    assert.match(sql, /agent_id=\$/);
    assert.equal(args.at(-1), 'owner');
    return { rows: [], rowCount: 0 };
  } };
  const dependencies = { '@/lib/database': { db: async () => pool }, '@/lib/bpo-entitlements': { bpoEntitlements: async () => ({ recordings: 1 }), bpoLeadUsage: async () => ({ recordings: 0 }) }, '@/lib/call-start': {}, '@/app/api/admin/credentials/route': {} };
  const service = load('lib/agent-call-detail.ts', dependencies, () => { throw new Error('No provider requests allowed'); });
  assert.equal((await service.agentCallDetail(id, 'owner')).status, 404);
  assert.equal((await service.agentCallCommand({ id, action: 'hangup' }, 'owner')).status, 404);
  assert.equal((await service.saveAgentCallNotes({ id, notes: 'test' }, 'owner')).status, 404);
  const recording = load('app/api/agent/calls/[id]/recording/route.ts', {
    ...dependencies,
    'next/headers': { cookies: async () => ({ get: () => ({ value: 'test-session' }) }) },
    '@/lib/session': { AGENT_SESSION_COOKIE: 'agent', readSession: async () => ({ role: 'AGENT', agentId: 'owner' }) },
    '@/lib/regular-agent': { requireRegularAgent: async () => ({ role: 'AGENT', agentId: 'owner' }) },
  });
  assert.equal((await recording.GET(new Request('http://localhost/recording'), { params: Promise.resolve({ id }) })).status, 404);
});

function dialer({ starting = false, liveCall = null, fetchMock = async () => Response.json({ callId: 'new-call' }) } = {}) {
  const React = require('react');
  const data = { ready: true, setup: { outbound_number: '+15555550456' }, liveCall, nextLead: { name: 'Test', number: '+15555550123' } };
  const states = [starting, '', false, data, 'ALL', ''];
  const navigations = [];
  const hooks = { ...React, useState: () => [states.shift(), () => {}], useEffect: () => {}, useRef: value => ({ current: value }) };
  const mod = load('app/agent/page.tsx', {
    react: hooks,
    'next/navigation': { useRouter: () => ({ push: url => navigations.push(url) }) },
    'next/link': { default: props => React.createElement('a',props) },
    '@/public/logomax.png': {},
    '@/app/components/agent-leads-docs-loading': { AgentLeadsDocsLoading: () => null },
    '@/app/components/agent-recordings': { AgentRecordings: () => null },
    '@/app/components/agent-call-queue': { AgentCallQueue: () => null },
    '@/app/components/agent-dashboard': { AgentDashboard: () => null },
  }, fetchMock, source => source.replace('function CallDialerPage(', 'export function CallDialerPage('));
  const tree = mod.CallDialerPage({ loading: false });
  const buttons = [];
  const visit = element => {
    if (!element || typeof element !== 'object') return;
    if (Array.isArray(element)) return element.forEach(visit);
    if (element.type === 'button' && ['start-call-btn','outline-call-btn'].includes(element.props.className)) buttons.push(element);
    visit(element.props?.children);
  };
  visit(tree);
  return { tree, buttons, navigations };
}

test('both start buttons are disabled and announce loading while a request is pending', () => {
  const ui = dialer({ starting: true });
  assert.equal(ui.buttons.length, 2);
  for (const button of ui.buttons) { assert.equal(button.props.disabled, true); assert.equal(button.props['aria-busy'], true); }
});

test('a live call disables both start buttons even if readiness response is stale', () => {
  const ui = dialer({ liveCall: { id: 'active-call', status: 'ANSWERED', lead_name: 'Test', lead_number: '+15555550123' } });
  assert.equal(ui.buttons.length, 2);
  for (const button of ui.buttons) assert.equal(button.props.disabled, true);
});

test('rapid clicks submit only once and navigate to the returned agent call page', async () => {
  let submits = 0, complete;
  const ui = dialer({ fetchMock: async () => { submits++; return new Promise(resolve => { complete = resolve; }); } });
  const first = ui.buttons[0].props.onClick();
  const second = ui.buttons[1].props.onClick();
  assert.equal(submits, 1);
  complete(Response.json({ callId: 'new-call' }, { status: 201 }));
  await Promise.all([first,second]);
  assert.deepEqual(ui.navigations, ['/agent/calls/new-call']);
});
