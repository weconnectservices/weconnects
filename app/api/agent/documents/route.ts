import { db } from "@/lib/database";
import { requireRegularAgent } from "@/lib/regular-agent";

export async function GET() {
  const session = await requireRegularAgent();
  if (!session) return Response.json({ message: "Unauthenticated" }, { status: 401 });
  const result = await (await db()).query(`SELECT id,lead_file_name,script_file_name,lead_file_url,script_file_url,lead_file_type,script_file_type,lead_headers,lead_rows,script_text,created_at FROM script_assignments WHERE agent_id=$1 ORDER BY created_at DESC`, [session.agentId]);
  return Response.json({ assignments: result.rows });
}
