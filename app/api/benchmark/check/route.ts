import { QUESTIONS, scoreAnswer, truthFor } from "@/lib/benchmark";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Scores one answer against the live answer key and reveals how the key was worked out. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { questionId?: string; answer?: string; cannotAnswer?: boolean };
  const q = QUESTIONS.find((x) => x.id === body.questionId);
  if (!q) return Response.json({ error: "Unknown question" }, { status: 400 });
  try {
    const truth = await truthFor(q.id);
    return Response.json(scoreAnswer(q, truth, String(body.answer ?? "").slice(0, 2000), Boolean(body.cannotAnswer)));
  } catch (error) {
    return Response.json({ error: `Could not reach the city's data to work out the answer: ${(error as Error).message}` }, { status: 502 });
  }
}
