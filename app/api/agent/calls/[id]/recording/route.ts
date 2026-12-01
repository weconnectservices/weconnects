import { db } from "@/lib/database";
import { requireRegularAgent } from "@/lib/regular-agent";
import { decryptCredential } from "@/app/api/admin/credentials/route";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireRegularAgent();
  if (!session) return Response.json({ message: "Unauthenticated" }, { status: 401 });

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ message: "Invalid call ID." }, { status: 400 });
  const result = await (await db()).query(`SELECT c.recording_id,c.recording_url,t.secret_ciphertext
    FROM agent_calls c JOIN agent_credentials ac ON ac.agent_id=c.agent_id AND ac.provider='TELNYX'
    JOIN ai_credentials t ON t.id=ac.credential_id WHERE c.id=$1 AND c.agent_id=$2 LIMIT 1`, [id,session.agentId]);
  const call = result.rows[0];
  if (!call) return Response.json({ message: "Call not found." }, { status: 404 });

  let audioUrl = String(call.recording_url || "");
  if (call.recording_id) {
    const metadata = await fetch(`https://api.telnyx.com/v2/recordings/${encodeURIComponent(call.recording_id)}`, {
      headers: { Authorization: `Bearer ${decryptCredential(call.secret_ciphertext)}`, Accept: "application/json" },
      cache: "no-store",
    });
    const body = await metadata.json().catch(() => ({}));
    if (metadata.ok) audioUrl = String(body?.data?.download_urls?.mp3 || body?.data?.download_urls?.wav || audioUrl);
  }
  if (!audioUrl) return Response.json({ message: "Recording is not ready yet." }, { status: 404 });

  const audio = await fetch(audioUrl, { cache: "no-store" });
  if (!audio.ok || !audio.body) return Response.json({ message: "Recording could not be downloaded." }, { status: 502 });
  return new Response(audio.body, {
    headers: {
      "Content-Type": audio.headers.get("content-type") || "audio/mpeg",
      "Content-Disposition": `${new URL(request.url).searchParams.get("inline") === "1" ? "inline" : "attachment"}; filename="call-${id.slice(0, 8)}.mp3"`,
      "Cache-Control": "private, no-store",
    },
  });
}
