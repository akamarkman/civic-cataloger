/**
 * The text line on Linq: check that an incoming webhook really came from Linq (Standard
 * Webhooks, `whsec_` secret, 5-minute replay window), pull the text out of a
 * `message.received` event, and send replies and the typing indicator.
 * Phone numbers stay in memory only; nothing here logs or stores them.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

const API = "https://api.linqapp.com/api/partner/v3";
const MAX_AGE_SECONDS = 300;

export function textLineEnabled(): boolean {
  return Boolean(process.env.LINQ_API_KEY && process.env.LINQ_WEBHOOK_SECRET);
}

/** True when the signature matches the raw body and the timestamp is within 5 minutes. */
export function verifySignature(
  secret: string,
  rawBody: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > MAX_AGE_SECONDS) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${rawBody}`).digest();
  return signature.split(" ").some((part) => {
    if (!part.startsWith("v1,")) return false;
    const given = Buffer.from(part.slice(3), "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export interface IncomingText {
  eventId: string;
  chatId: string;
  sender: string;
  text: string;
}

/** The parts of a one-to-one `message.received` event we answer; null for anything else. */
export function incomingText(event: unknown): IncomingText | null {
  const e = event as {
    event_type?: string;
    event_id?: string;
    data?: {
      direction?: string;
      chat?: { id?: string; is_group?: boolean };
      sender_handle?: { handle?: string; is_me?: boolean };
      parts?: { type?: string; value?: string }[];
    };
  };
  if (e?.event_type !== "message.received" || !e.event_id) return null;
  const d = e.data;
  if (!d || d.direction === "outbound" || d.sender_handle?.is_me) return null;
  if (d.chat?.is_group) return null;
  const chatId = d.chat?.id;
  const sender = d.sender_handle?.handle;
  const text = (d.parts ?? [])
    .filter((p) => p.type === "text" && typeof p.value === "string")
    .map((p) => p.value)
    .join("\n")
    .trim();
  if (!chatId || !sender || !text) return null;
  return { eventId: e.event_id, chatId, sender, text };
}

export function isStop(text: string): boolean {
  return /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*[.!]?\s*$/i.test(text);
}

async function linq(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { Authorization: `Bearer ${process.env.LINQ_API_KEY}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

export async function startTyping(chatId: string): Promise<void> {
  try {
    await linq("POST", `/chats/${encodeURIComponent(chatId)}/typing`);
  } catch (e) {
    console.error("linq typing failed:", (e as Error).message);
  }
}

/** Sends one text into the chat; a resend of the same event reuses the same key, so it is never sent twice. */
export async function sendText(chatId: string, text: string, idempotencyKey: string): Promise<boolean> {
  const res = await linq("POST", `/chats/${encodeURIComponent(chatId)}/messages`, {
    message: { parts: [{ type: "text", value: text }], idempotency_key: idempotencyKey },
  });
  if (!res.ok) console.error("linq send failed:", res.status, (await res.text()).slice(0, 300));
  return res.ok;
}
