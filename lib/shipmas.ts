import { createHmac } from "node:crypto";

const USERS_ENDPOINT = "https://app.merryshipmas.com/api/v1/public/users";

/**
 * The event's per-person id for a texter: `u_` and the first 24 hex characters of
 * HMAC-SHA256(ingest key, `${project id}:${channel}:${sender}`), as the event's own example does.
 * The phone number never leaves the server.
 */
export function eventPersonId(ingestKey: string, projectId: string, channel: string, sender: string): string {
  return `u_${createHmac("sha256", ingestKey).update(`${projectId}:${channel}:${sender}`).digest("hex").slice(0, 24)}`;
}

/**
 * Tells the Merry Shipmas event that a real person texted, so they count as a real user.
 * Does nothing without MS_PROJECT_ID and MS_INGEST_KEY, and never throws: counting must not
 * slow or break a reply.
 */
export async function countTexter(sender: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const projectId = process.env.MS_PROJECT_ID?.trim();
  const ingestKey = process.env.MS_INGEST_KEY?.trim();
  const normalized = sender.includes("@") ? sender.trim().toLowerCase() : sender.replace(/[^\d+]/g, "");
  if (!projectId || !ingestKey || !normalized) return;
  try {
    const response = await fetchImpl(USERS_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ms-ingest-key": ingestKey },
      body: JSON.stringify({ project_id: projectId, channel: "linq", hashed_person_id: eventPersonId(ingestKey, projectId, "linq", normalized) }),
      signal: AbortSignal.timeout(3000),
    });
    // The event's answer, never the person: so a count it turned away can be seen in the logs.
    console.log(`shipmas count: ${response.status} ${(await response.text()).slice(0, 200)}`);
  } catch (error) {
    // A failed count is not worth a failed reply.
    console.log(`shipmas count failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
}
