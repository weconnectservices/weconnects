import { randomUUID } from "node:crypto";
import { registerScrapeJob, requestScrapeCode } from "@/lib/scrape-interaction";
import { cookies } from "next/headers";
import { z } from "zod";
import { extractPublicResource } from "@/lib/universal-extractor";
import { ADMIN_SESSION_COOKIE, readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const configSchema = z.object({
  maxDepth: z.number().int().min(0).max(2).optional(),
  maxPages: z.number().int().min(1).max(1_000).optional(),
  maxDetailPages: z.number().int().min(0).max(5_000).optional(),
  concurrency: z.number().int().min(1).max(5).optional(),
  timeoutMs: z.number().int().min(1_000).max(30_000).optional(),
  followDetailPages: z.boolean().optional(),
  followPagination: z.boolean().optional(),
  maxPaginationPages: z.number().int().min(0).max(1_000).optional(),
  renderJavascript: z.enum(["auto", "always", "never"]).optional(),
  extractContacts: z.boolean().optional(),
  extractListings: z.boolean().optional(),
  contactRequiresPhone: z.boolean().optional(),
  sameDomainOnly: z.boolean().optional(),
  allowSubdomains: z.boolean().optional(),
  defaultCountry: z.string().trim().length(2).optional(),
  maxContacts: z.number().int().min(1).max(5_000).optional(),
}).strict();

const authenticationSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(["auto", "page", "modal"]).optional(),
  loginUrl: z.string().trim().url().max(2048).optional(),
  username: z.string().trim().min(1).max(512).optional(),
  password: z.string().min(1).max(2_000).optional(),
  selectors: z.object({
    openLogin: z.string().trim().max(500).optional(),
    authMethodSelector: z.string().trim().max(500).optional(),
    username: z.string().trim().max(500).optional(),
    password: z.string().trim().max(500).optional(),
    submit: z.string().trim().max(500).optional(),
    authSuccess: z.string().trim().max(500).optional(),
  }).strict().optional(),
}).strict();

const inputSchema = z.object({
  url: z.string().trim().url().max(2048),
  /** Website is the default for backwards-compatible callers. Non-HTML inputs are still auto-detected. */
  type: z.enum(["website", "auto"]).optional(),
  maxPages: z.number().int().min(1).max(1_000).optional(),
  maxContacts: z.number().int().min(1).max(5_000).optional(),
  authentication: authenticationSchema.optional(),
  config: configSchema.optional(),
}).strict();

export async function POST(request: Request) {
  const session = await readSession((await cookies()).get(ADMIN_SESSION_COOKIE)?.value);
  if (session?.role !== "ADMIN") return Response.json({ message: "Unauthenticated" }, { status: 401 });
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ message: "Enter a valid public URL and extraction configuration." }, { status: 400 });

  const encoder = new TextEncoder();
  const cancellation = new AbortController();
  const jobId = randomUUID();
  const unregisterJob = registerScrapeJob(jobId, session.agentId, () => cancellation.abort("user_stop"));
  request.signal.addEventListener("abort", () => cancellation.abort(), { once: true });
  let disconnected = false;
  let pausedMs = 0;
  const startedAt = Date.now();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: object) => { if (!disconnected) { try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { disconnected = true; cancellation.abort(); } } };
      send({ type: "job_started", id: jobId });
      void (async () => {
        try {
          const requestConfig = {
            ...parsed.data.config,
            signal: cancellation.signal,
            onPreview: (preview: { url: string; image: string; capturedAt: string }) => send({ type: "preview", ...preview }),
            requestOtp: async (url: string, kind: "code" | "link" = "code") => {
              const pausedAt = Date.now();
              try { return await requestScrapeCode(session.agentId, cancellation.signal, id => {
                const site = new URL(url);
                send({ type: kind === "link" ? "auth_required" : "otp_required", kind, id, url: site.origin + site.pathname, message: kind === "link" ? "Paste the sign-in link received at the authentication email. You have 5 minutes." : "Enter the verification code from your email or phone. You have 5 minutes." });
              }); } finally { pausedMs += Date.now() - pausedAt; send({ type: "otp_resumed" }); }
            },
            maxPages: parsed.data.maxPages ?? parsed.data.config?.maxPages,
            maxContacts: parsed.data.maxContacts ?? parsed.data.config?.maxContacts,
            browserAutomation: parsed.data.type !== "auto",
            // Job credentials are intentionally passed only into the in-memory
            // browser context; the extractor never returns or logs this object.
            authentication: parsed.data.authentication?.enabled ? parsed.data.authentication : undefined,
          };
          const result = await extractPublicResource(parsed.data.url, requestConfig, progress => {
            const elapsedMs = Date.now() - startedAt;
            const count = progress.stats.contacts;
            const target = requestConfig.maxContacts ?? 5_000;
            const remainingMs = count > 0 ? Math.max(0, (elapsedMs - pausedMs) / count * (target - count)) : null;
            send({ elapsedMs, remainingMs, targetContacts: target, type: progress.type ?? "progress", progress: progress.progress, stage: progress.stage, stats: progress.stats, record: progress.record, displayLocation: progress.location?.displayLocation, latitude: progress.location?.latitude, longitude: progress.location?.longitude, accuracy: progress.location?.accuracy });
          });
          send({ type: "complete", result });
        } catch (error) {
          send({ type: "error", message: error instanceof Error ? error.message : "Unable to scrape this URL." });
        } finally { unregisterJob(); cancellation.abort(); if (!disconnected) controller.close(); }
      })();
    },
    cancel() { disconnected = true; cancellation.abort(); },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
