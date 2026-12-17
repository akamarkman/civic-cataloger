import { hashSender } from "@/lib/conversations";
import { replyTo } from "@/lib/reply";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The web box: answers exactly as the text line does. Body: { message, conversation? }. */
export async function POST(request: Request) {
  let body: { message?: unknown; conversation?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send JSON: { \"message\": \"your question\" }" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message : "";
  if (!message.trim()) return Response.json({ error: "message is empty" }, { status: 400 });
  const raw = typeof body.conversation === "string" && /^[\w-]{8,64}$/.test(body.conversation) ? body.conversation : crypto.randomUUID();
  const conversation = hashSender(raw, "web");
  const { reply, brain } = await replyTo(conversation, "web", message);
  return Response.json({
    reply,
    conversation: raw,
    sources: brain?.sources ?? [],
    model: brain?.model ?? null,
    latencyMs: brain?.latencyMs ?? null,
    tokensPerSec: brain?.tokensPerSec ?? null,
    toolCalls: brain?.toolCalls.map((t) => t.name) ?? [],
  });
}
