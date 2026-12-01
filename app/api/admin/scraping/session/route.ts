import { cookies } from "next/headers";
import { ADMIN_SESSION_COOKIE, readSession } from "@/lib/session";
import { createScraperServiceToken } from "@/lib/scraper-service-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const session = await readSession((await cookies()).get(ADMIN_SESSION_COOKIE)?.value);
  if (session?.role !== "ADMIN") return Response.json({ message: "Unauthenticated" }, { status: 401 });
  const serviceUrl = process.env.SCRAPER_SERVICE_URL?.trim().replace(/\/$/, "");
  const secret = process.env.SCRAPER_SERVICE_SECRET?.trim();
  if (!serviceUrl || !secret) return Response.json({ local: true });
  return Response.json({ serviceUrl, token: createScraperServiceToken(session.agentId, secret) }, { headers: { "Cache-Control": "no-store" } });
}
