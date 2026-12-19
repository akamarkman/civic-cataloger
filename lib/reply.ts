/**
 * One incoming message to one reply, for both doors. Handles the START greeting, the
 * per-minute budget cap, the brain, and saving the (redacted) exchange.
 */
import { answer, type BrainResult, type ProgressEvent } from "./brain";
import type { Contact } from "./contacts";
import { answersLastMinute, loadConversation, resetConversation, saveExchange, type Channel } from "./conversations";
import { PLACES } from "./portals";
import { unlistedCityIn, unlistedReply } from "./unlisted-cities";

export const GREETING =
  "Hi, I'm Civic Cataloger. Ask me about a Bay Area city's public data and I'll answer with the number and the source, or say so if the data doesn't have it. Try: \"How many street trees does San Francisco have?\" Or text SUBSCRIBE to pick 311 & Bay Area hazard alerts.";

const BUSY = "Lots of questions right now. Please try again in a minute.";
const PER_MINUTE_CAP = 40;

export interface ReplyResult {
  reply: string;
  brain: BrainResult | null;
  /** The checked contact, when code answered without the brain (a city with no public data). */
  contact?: Contact | null;
}

/** Covered places as they are written in a question: "Contra Costa County", "Oakland", "SF". */
const COVERED = PLACES.map((p) => new RegExp(`(?<![A-Za-z])${p.name.replace(/,.*$/, "").replace(/\s+/g, "\\s+")}(?![A-Za-z])`, "i"));
const SF = /\bSF\b/;

/**
 * A question about a Bay Area city that publishes no open data, and names no covered place:
 * answered at once by code, since there is nothing to look up. (From an outside user who asked
 * about Concord.)
 */
export function noDataCityReply(message: string): { text: string; contact: Contact | null } | null {
  const hit = unlistedCityIn(message);
  if (!hit) return null;
  if (SF.test(hit.rest) || COVERED.some((re) => re.test(hit.rest))) return null;
  return unlistedReply(hit.city, message);
}

export function isStart(text: string): boolean {
  return /^\s*(start|hi|hello|hey)\s*[.!]?\s*$/i.test(text);
}

export async function replyTo(
  conversation: string,
  channel: Channel,
  text: string,
  onProgress?: (event: ProgressEvent) => void,
): Promise<ReplyResult> {
  const message = text.trim().slice(0, 500);
  if (!message || isStart(message)) {
    await resetConversation(conversation);
    return { reply: GREETING, brain: null };
  }
  if ((await answersLastMinute()) >= PER_MINUTE_CAP) return { reply: BUSY, brain: null };
  const noData = noDataCityReply(message);
  if (noData) {
    await saveExchange(conversation, channel, message, noData.text, { city: null, model: "code", latencyMs: 0, tokensPerSec: null });
    return { reply: noData.text, brain: null, contact: noData.contact };
  }
  const { city, history } = await loadConversation(conversation);
  let brain: BrainResult;
  try {
    brain = await answer(message, history, city, undefined, onProgress);
  } catch (e) {
    console.error("brain failed:", (e as Error).message);
    return { reply: "Sorry, I couldn't look that up just now. Please try again in a moment.", brain: null };
  }
  await saveExchange(conversation, channel, message, brain.reply, {
    city: brain.city,
    model: brain.model,
    latencyMs: brain.latencyMs,
    tokensPerSec: brain.tokensPerSec,
  });
  return { reply: brain.reply, brain };
}
