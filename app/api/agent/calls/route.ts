import { db } from "@/lib/database";
import { requireRegularAgent } from "@/lib/regular-agent";
import { CallStartError, startAgentCall } from "@/lib/call-start";
import { agentCallDetail, agentCallCommand, saveAgentCallNotes } from "@/lib/agent-call-detail";

const value = (row: unknown[], headers: string[], names: string[]) => {
  const index = headers.findIndex((header) => names.some((name) => String(header).toLowerCase().replace(/[^a-z]/g, "").includes(name)));
  return index >= 0 ? String(row[index] ?? "") : "";
};

const taskProgress = (call: { conversation_history?: unknown; transcript?: string }, script: string) => {
  const requirements = [
    ["Full Name", /full name|name of the client/i, /name|called|i'm|i am/i],
    ["Date of Birth", /date of birth|\bdob\b/i, /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|born|birth/i],
    ["Tenancy Start Date", /tenancy start date|how long.*property|at least 1 year/i, /tenan|moved|years? ago|since/i],
    ["Monthly Rent", /how much rent|monthly.*rent|rent monthly/i, /rent|£|pounds/i],
    ["Tenancy Type", /single or joint tenancy|joint tenancy/i, /single|joint|tenan/i],
    ["Health Issue", /health issue due to disrepair|health.*disrepair/i, /health|asthma|ill|sick|doctor|injur/i],
  ] as const;
  const expected = requirements.filter(([, scriptPattern]) => scriptPattern.test(script));
  const history = Array.isArray(call.conversation_history) ? call.conversation_history as Array<{ role?: string; content?: string }> : [];
  const answers = history.filter((turn) => turn.role === "user").map((turn) => String(turn.content || "")).join(" ") || String(call.transcript || "").split("\n").filter((line) => /^CLIENT:/i.test(line)).join(" ");
  const collected = expected.filter(([, , answerPattern]) => answerPattern.test(answers)).length;
  const percent = expected.length ? Math.round(collected / expected.length * 100) : 0;
  return { task_status: !answers ? "NOT_STARTED" : percent === 100 ? "COMPLETED" : "IN_PROGRESS", task_percent: percent, task_collected: collected, task_total: expected.length };
};

export async function GET(request: Request) {
  const session = await requireRegularAgent();
  if (!session) return Response.json({ message: "Unauthenticated" }, { status: 401 });
  try {
    const id = new URL(request.url).searchParams.get("id");
    if (id) return await agentCallDetail(id, session.agentId);
    const client = await db();
    const [profile, calls, metrics, assignment] = await Promise.all([
      client.query(`SELECT a.status, COALESCE(NULLIF(c.config->>'outboundNumber',''),NULLIF(c.config->>'outbound_number',''),NULLIF(c.config->>'phoneNumber',''),(SELECT value FROM jsonb_each_text(COALESCE(c.config,'{}'::jsonb)) item(key,value) WHERE key ILIKE '%outbound%' LIMIT 1)) outbound_number, EXISTS(SELECT 1 FROM agent_credentials x WHERE x.agent_id=a.id AND x.provider='TELNYX') has_telnyx, EXISTS(SELECT 1 FROM agent_credentials x WHERE x.agent_id=a.id AND x.provider='GROQ') has_groq, EXISTS(SELECT 1 FROM script_assignments x WHERE x.agent_id=a.id) has_script FROM agents a LEFT JOIN agent_credentials ac ON ac.agent_id=a.id AND ac.provider='TELNYX' LEFT JOIN ai_credentials c ON c.id=ac.credential_id WHERE a.id=$1`, [session.agentId]),
      client.query(`SELECT c.id,c.status,c.lead_name,c.lead_number,c.duration_seconds,c.outcome,c.created_at,c.answered_at,c.ended_at,c.recording_url,c.summary,c.transcript,c.conversation_history FROM agent_calls c WHERE c.agent_id=$1 AND c.call_type='LEAD' ORDER BY c.created_at DESC LIMIT 100`, [session.agentId]),
      client.query(`SELECT COUNT(*) FILTER (WHERE call_type='LEAD' AND created_at >= date_trunc('day',NOW()))::int calls_today, COUNT(*) FILTER (WHERE call_type='LEAD' AND status='COMPLETED')::int connected_calls, COALESCE(SUM(duration_seconds) FILTER (WHERE call_type='LEAD'),0)::int talk_seconds, COUNT(*) FILTER (WHERE call_type='LEAD')::int total_leads FROM agent_calls WHERE agent_id=$1`, [session.agentId]),
      client.query(`SELECT lead_headers,lead_rows,script_text FROM script_assignments WHERE agent_id=$1 ORDER BY created_at DESC LIMIT 1`, [session.agentId]),
    ]);
    const setup = profile.rows[0] ?? {};
    const headers = Array.isArray(assignment.rows[0]?.lead_headers) ? assignment.rows[0].lead_headers : [];
    const rows = Array.isArray(assignment.rows[0]?.lead_rows) ? assignment.rows[0].lead_rows : [];
    const claimed = await client.query("SELECT lead_number FROM lead_claims UNION SELECT phone_number AS lead_number FROM do_not_call");
    const claimedNumbers = new Set(claimed.rows.map((row) => String(row.lead_number)));
    const normalize = (number: string) => { const cleaned = number.trim().replace(/[\s()-]/g, ""); return cleaned.startsWith("+") ? cleaned : `+${cleaned}`; };
    const next = rows.map((row: unknown[]) => ({ name: value(row, headers, ["name","fullname","client"]), number: normalize(value(row, headers, ["phone","mobile","telephone","number"])) })).find((lead: {number:string}) => /^\+[1-9]\d{6,14}$/.test(lead.number) && !claimedNumbers.has(lead.number));
    const active = await client.query("SELECT id,status,lead_name,lead_number,created_at,answered_at FROM agent_calls WHERE agent_id=$1 AND status IN ('INITIATED','RINGING','ANSWERED') ORDER BY created_at DESC LIMIT 1", [session.agentId]);
    const live = active.rows[0];
    const limits = await client.query("SELECT daily_call_limit,(SELECT COUNT(*)::int FROM agent_calls WHERE agent_id=$1 AND created_at >= date_trunc('day',NOW())) calls_today FROM agents WHERE id=$1", [session.agentId]);
    const script = await client.query("SELECT script_text FROM script_assignments WHERE agent_id=$1 ORDER BY created_at DESC LIMIT 1", [session.agentId]);
    const setupReady = setup.status === "APPROVED" && setup.has_telnyx && setup.has_groq && setup.has_script && Boolean(script.rows[0]?.script_text?.trim()) && /^\+[1-9]\d{6,14}$/.test(normalize(setup.outbound_number || ""));
    const limitReached = limits.rows[0] && limits.rows[0].calls_today >= limits.rows[0].daily_call_limit;
    const blockedReason = live ? "A call is already active. Wait for it to end." : !setupReady ? "Approval, AI credentials, outbound number and script are required." : limitReached ? "Daily call limit reached." : !next ? "No uncalled, eligible leads remain." : "";
    const history = calls.rows.map((call) => ({ ...call, ...taskProgress(call, String(assignment.rows[0]?.script_text || "")) }));
    return Response.json({ ready: !blockedReason, blockedReason, setup, metrics: { ...metrics.rows[0], total_calls: Number(metrics.rows[0]?.total_leads || 0), total_leads: rows.length }, nextLead: next ?? null, liveCall: live ?? null, calls: history }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { console.error("Agent call data failed", error); return Response.json({ message: "Unable to load call data." }, { status: 503 }); }
}

export async function POST(request: Request) {
  const session = await requireRegularAgent();
  if (!session) return Response.json({ message: "Unauthenticated" }, { status: 401 });
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "start-agent") {
      const call = await startAgentCall(session.agentId);
      return Response.json({ message: "Call started.", callId: call.id }, { status: 201 });
    }
    return await agentCallCommand(body,session.agentId);
  } catch (error) {
    console.error("Agent call action failed", error);
    return Response.json({ message: error instanceof CallStartError ? error.message : "Call action failed. Please check call status before retrying." }, { status: error instanceof CallStartError ? error.status : 503 });
  }
}

export async function PATCH(request: Request) {
  const session = await requireRegularAgent();
  if (!session) return Response.json({ message: "Unauthenticated" }, { status: 401 });
  try { return await saveAgentCallNotes(await request.json().catch(() => null),session.agentId); }
  catch { return Response.json({ message: "Unable to save notes." }, { status: 503 }); }
}
