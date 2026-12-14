import { publicQuestions } from "@/lib/benchmark";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The benchmark questions, without answers. */
export async function GET() {
  return Response.json({ questions: publicQuestions() });
}
