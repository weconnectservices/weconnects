import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { extractPublicResource } from "../lib/universal-extractor";
import { verifyScraperServiceToken } from "../lib/scraper-service-auth";

type Challenge = { owner: string; resolve: (value: string) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
type Job = { owner: string; abort: AbortController };
const challenges = new Map<string, Challenge>();
const jobs = new Map<string, Job>();
const secret = process.env.SCRAPER_SERVICE_SECRET?.trim() || "";
const allowedOrigins = new Set((process.env.SCRAPER_ALLOWED_ORIGINS || "http://localhost:3000").split(",").map(value => value.trim()).filter(Boolean));
const serviceVersion = "2026-09-19-craigslist-direct-email-link";

function cors(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }
}

function json(res: ServerResponse, status: number, body: object) {
  res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body));
}

async function body(req: IncomingMessage) {
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 64 * 1024) throw new Error("Request is too large."); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function owner(req: IncomingMessage) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] || "";
  return secret ? verifyScraperServiceToken(token, secret)?.owner || null : null;
}

function waitForInteraction(ownerId: string, signal: AbortSignal, notify: (id: string) => void) {
  return new Promise<string>((resolve, reject) => {
    const id = randomUUID();
    const cleanup = () => { const item = challenges.get(id); if (item) clearTimeout(item.timer); challenges.delete(id); signal.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(new Error("Extraction cancelled.")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Verification expired. Start the extraction again.")); }, 10 * 60_000);
    challenges.set(id, { owner: ownerId, timer, resolve: value => { cleanup(); resolve(value); }, reject });
    signal.addEventListener("abort", abort, { once: true }); notify(id);
  });
}

async function scrape(req: IncomingMessage, res: ServerResponse, ownerId: string) {
  const input = await body(req);
  if (!input || typeof input.url !== "string") return json(res, 400, { message: "Enter a valid URL." });
  const abort = new AbortController(); const jobId = randomUUID(); jobs.set(jobId, { owner: ownerId, abort });
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  res.statusCode = 200; res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8"); res.setHeader("Cache-Control", "no-store, no-transform"); res.setHeader("X-Accel-Buffering", "no");
  const send = (event: object) => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  send({ type: "job_started", id: jobId });
  let pausedMs = 0; const startedAt = Date.now();
  try {
    const config = { ...input.config, maxPages: input.maxPages ?? input.config?.maxPages, maxContacts: input.maxContacts ?? input.config?.maxContacts, browserAutomation: input.type !== "auto", authentication: input.authentication?.enabled ? input.authentication : undefined, signal: abort.signal,
      onPreview: (preview: object) => send({ type: "preview", ...preview }),
      requestOtp: async (url: string, kind: "code" | "link" = "code") => { const pausedAt = Date.now(); try { return await waitForInteraction(ownerId, abort.signal, id => send({ type: "auth_required", id, kind, url: new URL(url).origin + new URL(url).pathname, message: kind === "link" ? "Paste the sign-in link received at the authentication email." : "Enter the verification code received at the authentication email or phone." })); } finally { pausedMs += Date.now() - pausedAt; send({ type: "auth_resumed" }); } },
    };
    const result = await extractPublicResource(input.url, config, progress => { const elapsedMs = Date.now() - startedAt; const count = progress.stats.contacts; const target = config.maxContacts ?? 5_000; send({ ...progress, type: progress.type ?? "progress", elapsedMs, remainingMs: count ? Math.max(0, (elapsedMs - pausedMs) / count * (target - count)) : null, targetContacts: target }); });
    send({ type: "complete", result });
  } catch (error) { send({ type: "error", message: error instanceof Error ? error.message : "Unable to scrape this URL." }); }
  finally { jobs.delete(jobId); abort.abort(); res.end(); }
}

createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method === "GET" && req.url === "/health") return json(res, 200, { ok: true, version: serviceVersion });
  const ownerId = owner(req); if (!ownerId) return json(res, 401, { message: "Invalid or expired scraper session." });
  try {
    if (req.method === "POST" && req.url === "/v1/scrape") return await scrape(req, res, ownerId);
    if (req.method === "POST" && req.url === "/v1/interactions") {
      const input = await body(req);
      if (input?.action === "cancel" && typeof input.id === "string") { const job = jobs.get(input.id); if (!job || job.owner !== ownerId) return json(res, 409, { message: "This extraction is no longer running." }); job.abort.abort(); return json(res, 200, { ok: true }); }
      const challenge = typeof input?.id === "string" ? challenges.get(input.id) : null;
      if (!challenge || challenge.owner !== ownerId || typeof input.value !== "string" || !input.value.trim()) return json(res, 409, { message: "This verification request expired." });
      challenge.resolve(input.value.trim()); return json(res, 200, { ok: true });
    }
    return json(res, 404, { message: "Not found" });
  } catch (error) { return json(res, 400, { message: error instanceof Error ? error.message : "Invalid request." }); }
}).listen(Number(process.env.PORT || 3001), "0.0.0.0", () => console.log(`Scraper service listening on ${process.env.PORT || 3001}`));
