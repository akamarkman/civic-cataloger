import { hashSender } from "@/lib/conversations";
import { replyTo } from "@/lib/reply";
import { detectSubscriptionSuggestion } from "@/lib/subscriptions";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The web box: answers exactly as the text line does. Body: { message, conversation?, stream? }. */
export async function POST(request: Request) {
  let body: { message?: unknown; conversation?: unknown; stream?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send JSON: { \"message\": \"your question\" }" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message : "";
  if (!message.trim()) return Response.json({ error: "message is empty" }, { status: 400 });
  const raw = typeof body.conversation === "string" && /^[\w-]{8,64}$/.test(body.conversation) ? body.conversation : crypto.randomUUID();
  const conversation = hashSender(raw, "web");

  const wantsStream =
    body.stream === true ||
    (request.headers.get("accept") ?? "").includes("text/event-stream");

  if (!wantsStream) {
    const { reply, brain } = await replyTo(conversation, "web", message);
    return Response.json({
      reply,
      conversation: raw,
      sources: brain?.sources ?? [],
      contact: brain?.contact ? { name: brain.contact.name, phone: brain.contact.phone, url: brain.contact.url } : null,
      model: brain?.model ?? null,
      latencyMs: brain?.latencyMs ?? null,
      tokensPerSec: brain?.tokensPerSec ?? null,
      toolCalls: brain?.toolCalls.map((t) => t.name) ?? [],
      suggestion: detectSubscriptionSuggestion(message, brain?.city ?? null),
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        const { reply, brain } = await replyTo(conversation, "web", message, (progress) => {
          send("progress", progress);
        });
        send("done", {
          reply,
          conversation: raw,
          sources: brain?.sources ?? [],
      contact: brain?.contact ? { name: brain.contact.name, phone: brain.contact.phone, url: brain.contact.url } : null,
          model: brain?.model ?? null,
          latencyMs: brain?.latencyMs ?? null,
          tokensPerSec: brain?.tokensPerSec ?? null,
          toolCalls: brain?.toolCalls.map((t) => t.name) ?? [],
          suggestion: detectSubscriptionSuggestion(message, brain?.city ?? null),
        });
      } catch (e) {
        send("error", { error: (e as Error).message || "Lookup failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
