import { recentTurns } from "@/lib/conversations";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The last 5 exchanges across the text line and the web box, phone numbers and emails blanked. */
export async function GET() {
  return Response.json({ turns: await recentTurns(5) }, { headers: { "Cache-Control": "no-store" } });
}
