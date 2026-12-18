import { hashSender } from "@/lib/conversations";
import { PLACES } from "@/lib/portals";
import {
  buildLiveDigest,
  buildSubscribeTextCommand,
  cancelSubscription,
  isLive311City,
  listSubscriptions,
  SUBSCRIPTION_TOPICS,
  upsertSubscription,
  type SubscriptionCadence,
  type SubscriptionTopic,
} from "@/lib/subscriptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_TOPICS = new Set<string>(SUBSCRIPTION_TOPICS.map((t) => t.id));
const VALID_CITIES = new Set<string>(PLACES.map((p) => p.key));

function subscriberFor(raw: unknown): string | null {
  if (typeof raw !== "string" || !/^[\w-]{8,64}$/.test(raw)) return null;
  return hashSender(raw, "web");
}

/** Lists active subscriptions for this web session plus the city list. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const sub = subscriberFor(url.searchParams.get("conversation"));
  const subscriptions = sub ? await listSubscriptions(sub) : [];
  const cities = PLACES.map((p) => ({
    key: p.key,
    name: p.name.replace(/, CA$/, ""),
    live311: isLive311City(p.key),
  }));
  return Response.json({ subscriptions, topics: SUBSCRIPTION_TOPICS, cities });
}

/** Saves a subscription (or builds a preview-only digest) with zero AI tokens. */
export async function POST(request: Request) {
  let body: { conversation?: unknown; city?: unknown; topic?: unknown; cadence?: unknown; previewOnly?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const city = typeof body.city === "string" && VALID_CITIES.has(body.city) ? body.city : "";
  if (!city) return Response.json({ error: "Pick a Bay Area city or county" }, { status: 400 });

  const topic: SubscriptionTopic =
    typeof body.topic === "string" && VALID_TOPICS.has(body.topic)
      ? (body.topic as SubscriptionTopic)
      : "city-digest";
  const cadence: SubscriptionCadence = body.cadence === "daily" ? "daily" : "weekly";
  const textCommand = buildSubscribeTextCommand(city, topic, cadence);

  if (body.previewOnly === true) {
    const digest = await buildLiveDigest(city, topic, cadence);
    return Response.json({ digest, textCommand });
  }

  const sub = subscriberFor(body.conversation);
  if (!sub) return Response.json({ error: "Missing valid conversation id" }, { status: 400 });

  const subscription = await upsertSubscription(sub, "web", city, topic, cadence);
  const digest = await buildLiveDigest(city, topic, cadence);
  const subscriptions = await listSubscriptions(sub);
  return Response.json({ subscription, digest, subscriptions, textCommand });
}

/** Cancels a subscription for this web session. */
export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const sub = subscriberFor(url.searchParams.get("conversation"));
  const id = Number(url.searchParams.get("id"));
  if (!sub || !Number.isInteger(id) || id <= 0) {
    return Response.json({ error: "Missing conversation or subscription id" }, { status: 400 });
  }
  await cancelSubscription(sub, id);
  const subscriptions = await listSubscriptions(sub);
  return Response.json({ ok: true, subscriptions });
}
