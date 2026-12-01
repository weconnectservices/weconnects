import { cookies } from "next/headers";
import { z } from "zod";
import { ADMIN_SESSION_COOKIE, readSession } from "@/lib/session";
import { cancelScrapeJob, submitScrapeCode } from "@/lib/scrape-interaction";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const session = await readSession((await cookies()).get(ADMIN_SESSION_COOKIE)?.value);
  if (session?.role !== "ADMIN") return Response.json({ message: "Unauthenticated" }, { status: 401 });
  const parsed = z.union([
    z.object({ id: z.string().uuid(), action: z.literal("cancel") }).strict(),
    z.object({ id: z.string().uuid(), code: z.string().trim().min(1).max(32).regex(/^[a-zA-Z0-9 -]+$/) }).strict(),
    z.object({ id: z.string().uuid(), value: z.string().trim().url().max(4096) }).strict(),
  ]).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ message: "Enter a valid scraper interaction." }, { status: 400 });
  if ("action" in parsed.data) {
    if (!cancelScrapeJob(parsed.data.id, session.agentId)) return Response.json({ message: "This extraction is no longer running." }, { status: 409 });
    return Response.json({ ok: true, stopped: true });
  }
  const value = "code" in parsed.data ? parsed.data.code : parsed.data.value;
  if (!submitScrapeCode(parsed.data.id, session.agentId, value)) return Response.json({ message: "This verification request expired. Restart the extraction." }, { status: 409 });
  return Response.json({ ok: true });
}
