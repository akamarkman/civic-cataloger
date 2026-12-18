import { sendText, textLineEnabled } from "@/lib/linq";
import {
  buildLiveDigest,
  formatDigestForText,
  listDueLinqSubscriptions,
  markSubscriptionSent,
} from "@/lib/subscriptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization") ?? "";
  return auth === `Bearer ${secret}`;
}

async function runAlerts(request: Request): Promise<Response> {
  if (!isAuthorized(request)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!textLineEnabled()) {
    return Response.json({ error: "text line not configured" }, { status: 503 });
  }

  const now = new Date();
  const dateStamp = now.toISOString().slice(0, 10);
  const due = await listDueLinqSubscriptions(now);

  let sent = 0;
  let failed = 0;

  for (const sub of due) {
    try {
      const digest = await buildLiveDigest(sub.city, sub.topic, sub.cadence);
      const header = `Civic Cataloger ${sub.cadence} alert (${digest.cityName} — ${digest.topicLabel}):`;
      const text = formatDigestForText(digest, header);
      const ok = await sendText(sub.chatId, text, `alert-${sub.id}-${dateStamp}`);
      if (ok) {
        await markSubscriptionSent(sub.id);
        sent++;
      } else {
        failed++;
      }
    } catch (e) {
      console.error(`cron alert failed for sub ${sub.id}:`, (e as Error).message);
      failed++;
    }
  }

  return Response.json({ ok: true, date: dateStamp, due: due.length, sent, failed });
}

export async function GET(request: Request) {
  return runAlerts(request);
}

export async function POST(request: Request) {
  return runAlerts(request);
}
