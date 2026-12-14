import { leaderboard, saveRun } from "@/lib/benchmark";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SETUPS = ["With Civic Cataloger", "Without Civic Cataloger", "Other tools"];

export async function GET() {
  return Response.json({ runs: await leaderboard() });
}

/** Scores a full run on the server, against the live answer key, and adds it to the leaderboard. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { assistant?: string; setup?: string; answers?: { questionId: string; answer: string; cannotAnswer: boolean }[] };
  const assistant = String(body.assistant ?? "").trim();
  if (!assistant) return Response.json({ error: "Name the assistant you tested, e.g. 'Claude Opus 5.5'." }, { status: 400 });
  if (!SETUPS.includes(String(body.setup))) return Response.json({ error: `Setup must be one of: ${SETUPS.join(", ")}` }, { status: 400 });
  if (!Array.isArray(body.answers) || !body.answers.length) return Response.json({ error: "No answers." }, { status: 400 });
  try {
    return Response.json(await saveRun({ assistant, setup: String(body.setup), answers: body.answers.slice(0, 50) }));
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 502 });
  }
}
