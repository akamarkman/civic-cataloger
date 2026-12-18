import { after } from "next/server";
import { db } from "@/lib/db";
import { hashSender, resetConversation } from "@/lib/conversations";
import { incomingText, isStop, sendText, startTyping, verifySignature } from "@/lib/linq";
import { GREETING, isStart, replyTo } from "@/lib/reply";
import { countTexter } from "@/lib/shipmas";
import { cancelAllSubscriptions, clearSubscriptionFlow, handleLinqSubscriptionCommand } from "@/lib/subscriptions";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Records the event id; false when it was already seen (Linq resends until it hears back). */
async function firstDelivery(eventId: string): Promise<boolean> {
  const query = await db();
  const rows = await query("insert into webhook_events (event_id) values ($1) on conflict do nothing returning event_id", [eventId]);
  return rows.length > 0;
}

/**
 * The text line. Linq posts every event here; we check it is really from Linq, answer
 * "received" at once, and do the lookup after the response so Linq's 10-second limit holds.
 */
export async function POST(request: Request) {
  const secret = process.env.LINQ_WEBHOOK_SECRET;
  if (!secret || !process.env.LINQ_API_KEY) return Response.json({ error: "text line not configured" }, { status: 503 });

  const raw = await request.text();
  const ok = verifySignature(secret, raw, {
    id: request.headers.get("webhook-id"),
    timestamp: request.headers.get("webhook-timestamp"),
    signature: request.headers.get("webhook-signature"),
  });
  if (!ok) return Response.json({ error: "bad signature" }, { status: 401 });

  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const incoming = incomingText(event);
  if (!incoming) return Response.json({ ok: true, ignored: true });
  if (!(await firstDelivery(incoming.eventId))) return Response.json({ ok: true, duplicate: true });
  const conversation = hashSender(incoming.sender, "linq");
  const key = `reply-${incoming.eventId}`;

  if (isStop(incoming.text)) {
    const wantsUnsubReply = /^\s*unsubscribe\b/i.test(incoming.text);
    after(async () => {
      await clearSubscriptionFlow(conversation);
      const n = await cancelAllSubscriptions(conversation);
      if (wantsUnsubReply) {
        const msg = n > 0
          ? `Unsubscribed from ${n} alert${n === 1 ? "" : "s"}. Text SUBSCRIBE anytime to restart.`
          : "You don't have any active alerts right now.";
        await sendText(incoming.chatId, msg, key);
      }
    });
    return Response.json({ ok: true, stopped: true });
  }

  after(() => countTexter(incoming.sender));
  after(async () => {
    if (isStart(incoming.text)) {
      // The greeting needs no lookup: send it at once, and forget the old conversation alongside.
      await Promise.all([
        sendText(incoming.chatId, GREETING, key),
        resetConversation(conversation),
        clearSubscriptionFlow(conversation),
      ]);
      return;
    }
    const subReply = await handleLinqSubscriptionCommand(conversation, incoming.chatId, incoming.text);
    if (subReply) {
      await sendText(incoming.chatId, subReply, key);
      return;
    }
    const typing = startTyping(incoming.chatId);
    const { reply } = await replyTo(conversation, "linq", incoming.text);
    await typing;
    await sendText(incoming.chatId, reply, key);
  });
  return Response.json({ ok: true });
}
