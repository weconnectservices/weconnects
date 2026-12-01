const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { chromium } = require('playwright');

function loadExtractor() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'universal-extractor.ts'), 'utf8');
  const code = ts.transpileModule(source + '\nexport { revealBrowserContact };', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => name === 'node:dns/promises' ? { lookup: async () => [{ address: '93.184.216.34' }] } : require(name), mod, mod.exports);
  return mod.exports;
}

const extractor = loadExtractor();
const targetUrl = 'https://auth-fixture.test/listings';
const loggedInPage = '<!doctype html><html><body><span id="auth-success">Signed in</span><button>Log out</button><article data-testid="listing">Authenticated listing discovery is ready</article></body></html>';
const loginPage = [
  '<!doctype html><html><body>',
  '<header><button id="header-login">Login</button></header>',
  '<main>Public listing shell</main>',
  '<script>',
  'document.addEventListener("click", function(event) {',
  '  if (event.target.id === "header-login") { document.body.insertAdjacentHTML("beforeend", \'<div role="dialog"><button>Continue with Google</button><button>Continue with Apple</button><button>Continue with Facebook</button><button id="email-method">Continue with email</button></div>\'); }',
  '  if (event.target.id === "email-method") { document.querySelector("[role=dialog]").innerHTML = \'<form id="email-form"><label>Email<input type="email" name="email"></label><button type="submit">Continue</button></form>\'; }',
  '});',
  'document.addEventListener("submit", function(event) {',
  '  event.preventDefault();',
  '  if (event.target.id === "email-form") { document.querySelector("[role=dialog]").innerHTML = \'<form id="password-form"><label>Password<input type="password" name="password"></label><button type="submit">Log in</button></form>\'; return; }',
  '  if (event.target.id === "password-form") { document.cookie = "fixture_auth=yes; Path=/"; document.querySelector("[role=dialog]").remove(); document.body.insertAdjacentHTML("beforeend", \'<span id="auth-success">Signed in</span><button>Log out</button><article data-testid="listing">Authenticated listing discovery is ready</article>\'); }',
  '});',
  '</script></body></html>',
].join('');

test('completes a header-login, email-choice, email-step, password-step flow in one browser context', { concurrency: false, timeout: 60_000 }, async t => {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    t.skip('Playwright Chromium is unavailable: ' + (error instanceof Error ? error.message : String(error)));
    return;
  }
  t.after(() => browser.close());
  const context = await browser.newContext();
  let targetVisits = 0;
  try {
    await context.route('https://auth-fixture.test/**', async route => {
      const request = route.request();
      targetVisits += 1;
      const authenticated = (request.headers().cookie || '').includes('fixture_auth=yes');
      await route.fulfill({ status: 200, contentType: 'text/html', body: authenticated ? loggedInPage : loginPage });
    });
    const page = await context.newPage();
    const events = [];
    await extractor.authenticateWebsite(page, targetUrl, {
      ...extractor.defaultExtractorConfig,
      timeoutMs: 3_000,
      authentication: {
        enabled: true,
        mode: 'modal',
        username: 'fixture@example.test',
        password: 'not-logged',
        selectors: { authSuccess: '#auth-success' },
      },
    }, event => events.push(event));

    assert.equal(page.context(), context, 'authentication must retain the original BrowserContext');
    assert.equal(page.url(), targetUrl, 'the original target must be reopened after sign-in');
    assert.equal(await page.locator('[data-testid="listing"]').isVisible(), true, 'the authenticated listing surface is ready for discovery');
    assert.ok(targetVisits >= 2, 'the target is opened once before and once after authentication');
    assert.ok(events.includes('[AUTH] Continue with email clicked'));
    assert.ok(events.includes('[AUTH] Email submitted'));
    assert.ok(events.includes('[AUTH] Credentials submitted'));
    assert.ok(events.includes('[AUTH] Authentication verified'));
    assert.ok(events.includes('[AUTH] Returning to original target'));
    assert.ok(extractor.scoreAuthenticationMethod('Continue with email') > extractor.scoreAuthenticationMethod('Continue with Google'));
  } finally {
    await context.close();
    await browser.close();
  }
});

for (const split of [false, true]) test(`resumes email-only OTP authentication (${split ? 'split digits' : 'single field'})`, { timeout: 120000 }, async t => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) { t.skip('Chromium unavailable: ' + error.message); return; }
  t.after(() => browser.close());
  const context = await browser.newContext();
  let requested = 0;
  const fields = split ? Array.from({ length: 6 }, () => '<input inputmode="numeric" maxlength="1">').join('') : '<input autocomplete="one-time-code">';
  const body = `<html><body><form id="email"><input type="email"><button>Continue</button></form><script>
    document.addEventListener('submit', event => {
      event.preventDefault();
      if (event.target.id === 'email') { document.body.innerHTML = '<form id="otp"><p>One-time code</p>${fields}<button>Verify</button></form>'; }
      else if (Array.from(document.querySelectorAll('input')).map(input => input.value).join('') === '123456') {
        document.cookie = 'fixture_auth=yes; Path=/'; document.body.innerHTML = '<span id="auth-success">Signed in</span><button>Log out</button>';
      }
    });</script></body></html>`;
  try {
    await context.route('https://auth-fixture.test/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: (route.request().headers().cookie || '').includes('fixture_auth=yes') ? loggedInPage : body }));
    const page = await context.newPage();
    await extractor.authenticateWebsite(page, targetUrl, { ...extractor.defaultExtractorConfig, timeoutMs: 2000,
      authentication: { enabled: true, username: 'fixture@example.test', selectors: { authSuccess: '#auth-success' } },
      requestOtp: async () => { requested++; assert.equal(await page.locator('#otp').isVisible(), true); return '123456'; },
    }, () => {});
    assert.equal(requested, 1);
    assert.equal(await page.locator('[data-testid="listing"]').isVisible(), true);
  } finally { await context.close(); await browser.close(); }
});

test('requests a Craigslist-style email login link before treating rejected credentials as final', { timeout: 60000 }, async t => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) { t.skip('Chromium unavailable: ' + error.message); return; }
  t.after(() => browser.close());
  const context = await browser.newContext();
  let requested = 0;
  const body = `<html><body><form id="login"><input id="inputEmailHandle"><input id="inputPassword" type="password"><button>Log in</button></form><script>
    document.addEventListener('submit', event => {
      event.preventDefault();
      if (event.target.id === 'login') document.body.innerHTML = '<p>Further verification required. Try again or <a id="reveal" href="#">click here</a> to receive a one-time login link.<\/p><input type="submit" value="E-mail a login link">';
      if (event.target.id === 'email-link') document.body.innerHTML = '<p>Check your email. A one-time login link was sent.<\/p>';
    });
    document.addEventListener('click', event => {
      if (event.target.id === 'reveal') { event.preventDefault(); document.body.innerHTML = '<form id="email-link"><input id="inputEmailHandle"><input type="submit" value="E-mail a login link"><\/form>'; }
    });<\/script></body></html>`;
  try {
    await context.route('https://auth-fixture.test/**', route => {
      if (new URL(route.request().url()).pathname === '/magic') return route.fulfill({ status: 200, headers: { 'Set-Cookie': 'fixture_auth=yes; Path=/' }, contentType: 'text/html', body: loggedInPage });
      return route.fulfill({ status: 200, contentType: 'text/html', body: (route.request().headers().cookie || '').includes('fixture_auth=yes') ? loggedInPage : body });
    });
    const page = await context.newPage();
    const events = [];
    await extractor.authenticateWebsite(page, targetUrl, { ...extractor.defaultExtractorConfig, timeoutMs: 2000,
      authentication: { enabled: true, username: 'fixture@example.test', password: 'rejected', selectors: { authSuccess: '#auth-success' } },
      requestOtp: async (_url, kind) => { requested++; assert.equal(kind, 'link'); assert.match(await page.locator('body').innerText(), /Check your email/i); return 'https://auth-fixture.test/magic'; },
    }, event => events.push(event));
    assert.equal(requested, 1);
    assert.ok(events.includes('[AUTH] Opening the one-time sign-in link option'));
    assert.ok(events.includes('[AUTH] Requesting a one-time sign-in link at the authentication email'));
    assert.equal(await page.locator('[data-testid="listing"]').isVisible(), true);
  } finally { await context.close(); await browser.close(); }
});

test('uses Craigslist email-link submission directly with a blank password', { timeout: 60000 }, async t => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) { t.skip('Chromium unavailable: ' + error.message); return; }
  t.after(() => browser.close());
  const context = await browser.newContext();
  const craigslistUrl = 'https://www.craigslist.org/account/login';
  let requested = 0;
  const body = `<html><body><form id="login"><input id="inputEmailHandle"><input id="inputPassword" type="password"><input id="email-link" type="submit" value="E-mail a login link"><input type="submit" value="Log in"></form><script>
    document.addEventListener('submit', event => { event.preventDefault(); if (event.submitter.id === 'email-link' && !document.querySelector('#inputPassword').value) document.body.innerHTML = '<p>Login link sent. Check your email.<\/p>'; });<\/script></body></html>`;
  try {
    await context.route('https://www.craigslist.org/**', route => {
      if (new URL(route.request().url()).pathname === '/account/magic') return route.fulfill({ status: 200, headers: { 'Set-Cookie': 'fixture_auth=yes; Path=/' }, contentType: 'text/html', body: loggedInPage });
      return route.fulfill({ status: 200, contentType: 'text/html', body: (route.request().headers().cookie || '').includes('fixture_auth=yes') ? loggedInPage : body });
    });
    const page = await context.newPage();
    await extractor.authenticateWebsite(page, craigslistUrl, { ...extractor.defaultExtractorConfig, timeoutMs: 2000,
      authentication: { enabled: true, username: 'fixture@example.test', password: undefined, selectors: { authSuccess: '#auth-success' } },
      requestOtp: async (_url, kind) => { requested++; assert.equal(kind, 'link'); assert.match(await page.locator('body').innerText(), /Login link sent/i); return 'https://www.craigslist.org/account/magic'; },
    }, () => {});
    assert.equal(requested, 1);
    assert.equal(await page.locator('[data-testid="listing"]').isVisible(), true);
  } finally { await context.close(); await browser.close(); }
});


test('reveals both phone and email after controls change positions', { timeout: 60000 }, async t => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) { t.skip('Chromium unavailable: ' + error.message); return; }
  try {
    const page = await browser.newPage();
    await page.setContent(`<button onclick="this.outerHTML='<a href=tel:+442079460123>+442079460123</a>'">Show phone</button><button onclick="this.outerHTML='<a href=mailto:seller@example.test>seller@example.test</a>'">View email</button><button onclick="document.body.dataset.sent='yes'">Send message</button>`);
    const result = await extractor.revealBrowserContact(page, extractor.defaultExtractorConfig);
    assert.equal(result.clicked, true);
    assert.equal(await page.locator('a[href^="tel:"]').count(), 1);
    assert.equal(await page.locator('a[href^="mailto:"]').count(), 1);
    assert.equal(await page.locator('body').getAttribute('data-sent'), null);
  } finally { await browser.close(); }
});
