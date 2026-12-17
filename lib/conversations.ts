/**
 * Conversation memory for the text line and the web box. Phone numbers are never stored:
 * a conversation is keyed by an HMAC of the sender, and every saved message has phone
 * numbers and email addresses blanked before it is written.
 */
import { createHmac } from "node:crypto";
import { db } from "./db";
import type { Turn } from "./brain";

export type Channel = "linq" | "web";

function hashSecret(): string {
  const secret = process.env.SENDER_HASH_SECRET || process.env.CATALOG_WRITE_SECRET;
  if (!secret) throw new Error("SENDER_HASH_SECRET must be set");
  return secret;
}

/** A stable id for a sender that cannot be turned back into the number: u_ plus 24 hex characters. */
export function hashSender(sender: string, channel: Channel): string {
  // A phone number loses its spacing and punctuation; an iMessage email address is only lowercased,
  // so two different email senders never collapse into one conversation.
  const normalized = channel !== "linq" ? sender : sender.includes("@") ? sender.trim().toLowerCase() : sender.replace(/[^\d+]/g, "");
  return `u_${createHmac("sha256", hashSecret()).update(`${channel}:${normalized}`).digest("hex").slice(0, 24)}`;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// 7+ digits with common separators, optionally with a leading + or (area code).
const PHONE = /(?:\+?\d[\s().-]*){7,}\d/g;

/** Blanks phone numbers and email addresses. Years, counts and short numbers are kept. */
export function redact(text: string): string {
  return text.replace(EMAIL, "[email]").replace(PHONE, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone]" : m));
}

export async function loadConversation(id: string): Promise<{ city: string | null; history: Turn[] }> {
  const query = await db();
  const [conv] = await query("select city from conversations where id = $1", [id]);
  const rows = await query(
    "select role, text from (select id, role, text from turns where conversation = $1 order by id desc limit 6) t order by id",
    [id],
  );
  return { city: (conv?.city as string) ?? null, history: rows.map((r) => ({ role: r.role as Turn["role"], text: r.text as string })) };
}

export async function saveExchange(
  id: string,
  channel: Channel,
  question: string,
  reply: string,
  meta: { city: string | null; model: string; latencyMs: number; tokensPerSec: number | null },
): Promise<void> {
  const query = await db();
  await query(
    `insert into conversations (id, channel, city, updated_at) values ($1, $2, $3, now())
     on conflict (id) do update set city = coalesce($3, conversations.city), updated_at = now()`,
    [id, channel, meta.city],
  );
  await query("insert into turns (conversation, channel, role, text) values ($1, $2, 'user', $3)", [id, channel, redact(question)]);
  await query(
    "insert into turns (conversation, channel, role, text, model, latency_ms, tokens_per_sec) values ($1, $2, 'assistant', $3, $4, $5, $6)",
    [id, channel, redact(reply), meta.model, meta.latencyMs, meta.tokensPerSec],
  );
}

/** Forgets the conversation's place and history, e.g. after START. */
export async function resetConversation(id: string): Promise<void> {
  const query = await db();
  await query("delete from turns where conversation = $1", [id]);
  await query("delete from conversations where id = $1", [id]);
}

export interface PublicTurn {
  channel: Channel;
  question: string;
  reply: string;
  model: string | null;
  latencyMs: number | null;
  tokensPerSec: number | null;
  at: string;
}

/** The last exchanges across all conversations, for the companion page. Already redacted. */
export async function recentTurns(limit = 5): Promise<PublicTurn[]> {
  const query = await db();
  const rows = await query(
    `select a.channel, q.text as question, a.text as reply, a.model, a.latency_ms, a.tokens_per_sec, a.created_at
     from turns a
     join lateral (select text from turns q where q.conversation = a.conversation and q.id < a.id and q.role = 'user' order by q.id desc limit 1) q on true
     where a.role = 'assistant'
     order by a.id desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    channel: r.channel as Channel,
    question: r.question as string,
    reply: r.reply as string,
    model: (r.model as string) ?? null,
    latencyMs: r.latency_ms === null ? null : Number(r.latency_ms),
    tokensPerSec: r.tokens_per_sec === null ? null : Number(r.tokens_per_sec),
    at: new Date(r.created_at as string).toISOString(),
  }));
}

/** Answers saved in the last minute, across everyone: a cap that protects the model budget. */
export async function answersLastMinute(): Promise<number> {
  const query = await db();
  const [row] = await query("select count(*)::int as n from turns where role = 'assistant' and created_at > now() - interval '1 minute'");
  return Number(row?.n ?? 0);
}
