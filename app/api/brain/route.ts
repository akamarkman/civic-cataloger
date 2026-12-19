import type { Contact } from "@/lib/contacts";
import { hashSender } from "@/lib/conversations";
import { replyTo } from "@/lib/reply";
import { detectSubscriptionSuggestion } from "@/lib/subscriptions";

/** The contact as the web box shows it: name, phone and the page to open. */
function contactOut(c: Contact | null) {
  return c ? { name: c.name, phone: c.phone, url: c.url } : null;
}

export const runtime = "nodejs";
export const maxDuration = 60;

function immediateProgressLabel(message: string): string {
  const m = message.toLowerCase();
  const city =
    /\b(san francisco|sf)\b/.test(m)
      ? "San Francisco"
      : /\boakland\b/.test(m)
        ? "Oakland"
        : /\bsan jose\b/.test(m)
          ? "San Jose"
          : /\bberkeley\b/.test(m)
            ? "Berkeley"
            : /\bpalo alto\b/.test(m)
              ? "Palo Alto"
              : "Bay Area";
  if (/\b(311|pothole|dumping|graffiti|encampment|cleaning|abandoned)\b/.test(m)) {
    return `Querying ${city} 311 open data…`;
  }
  return `Searching ${city} open data…`;
}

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
    const { reply, brain, contact: codeContact } = await replyTo(conversation, "web", message);
    return Response.json({
      reply,
      conversation: raw,
      sources: brain?.sources ?? [],
      contact: contactOut(brain?.contact ?? codeContact ?? null),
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
      // Flush headers & first status line immediately before DB/cold-start work begins.
      controller.enqueue(encoder.encode(`: stream-open\n\n`));
      send("progress", { step: "connect", label: immediateProgressLabel(message) });
      try {
        const { reply, brain, contact: codeContact } = await replyTo(conversation, "web", message, (progress) => {
          send("progress", progress);
        });
        send("done", {
          reply,
          conversation: raw,
          sources: brain?.sources ?? [],
      contact: contactOut(brain?.contact ?? codeContact ?? null),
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
