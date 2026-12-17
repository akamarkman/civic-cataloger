/**
 * Zero-token 311 & city-data subscriptions and live digest builder.
 *
 * Detecting when to suggest a subscription and generating the daily/weekly digest both run
 * directly in code against city open-data APIs and our catalog database -- zero AI tokens.
 */
import { db } from "./db";
import { PLACES } from "./portals";

export type SubscriptionTopic = "potholes" | "illegal-dumping" | "street-cleaning" | "city-digest";
export type SubscriptionCadence = "daily" | "weekly";

export interface TopicInfo {
  id: SubscriptionTopic;
  label: string;
}

export const SUBSCRIPTION_TOPICS: TopicInfo[] = [
  { id: "potholes", label: "Potholes & road damage" },
  { id: "illegal-dumping", label: "Illegal dumping & trash" },
  { id: "street-cleaning", label: "Street & sidewalk cleaning" },
  { id: "city-digest", label: "City 311 & open-data digest" },
];

export interface SubscriptionSuggestion {
  topic: SubscriptionTopic;
  topicLabel: string;
  suggestedCity: string | null;
}

export interface SubscriptionRecord {
  id: number;
  city: string;
  cityName: string;
  topic: SubscriptionTopic;
  topicLabel: string;
  cadence: SubscriptionCadence;
  live311: boolean;
  createdAt: string;
}

export interface DigestPreview {
  city: string;
  cityName: string;
  topic: SubscriptionTopic;
  topicLabel: string;
  cadence: SubscriptionCadence;
  live311: boolean;
  headline: string;
  periodLabel: string;
  breakdown: { label: string; count: number }[];
  sourceTitle: string;
  sourceUrl: string;
  dataAsOf: string | null;
  note?: string;
}

export const LIVE_311_CITY_KEYS = ["san-francisco", "oakland", "berkeley", "san-jose", "palo-alto"] as const;

export function isLive311City(cityKey: string): boolean {
  return (LIVE_311_CITY_KEYS as readonly string[]).includes(cityKey);
}

export function topicLabelFor(topic: SubscriptionTopic): string {
  return SUBSCRIPTION_TOPICS.find((t) => t.id === topic)?.label ?? "City 311 & open-data digest";
}

export function placeNameFor(cityKey: string): string {
  return PLACES.find((p) => p.key === cityKey)?.name.replace(/, CA$/, "") ?? cityKey;
}

/** Pure keyword detector (0 AI tokens): suggests a 311/digest subscription when relevant. */
export function detectSubscriptionSuggestion(question: string, detectedCity: string | null): SubscriptionSuggestion | null {
  const q = question.toLowerCase();
  let topic: SubscriptionTopic | null = null;

  if (/\b(pothole|potholes|pavement|road\s+(damage|problem|repair|condition)|street\s+segment|resurfac)/i.test(q)) {
    topic = "potholes";
  } else if (/\b(illegal\s+dump|dumping|bulky\s+item|abandoned\s+trash|litter|garbage|trash\s+complaint)/i.test(q)) {
    topic = "illegal-dumping";
  } else if (/\b(street\s+(and\s+sidewalk\s+)?cleaning|sidewalk\s+cleaning|street\s+sweep|graffiti|encampment)/i.test(q)) {
    topic = "street-cleaning";
  } else if (/\b(311|subscribe|subscription|alert|alerts|weekly|daily|digest|notify|notifications|watch)\b/i.test(q)) {
    topic = "city-digest";
  }

  if (!topic) return null;

  // Try to infer city from text if the model didn't already set one.
  let city = detectedCity && PLACES.some((p) => p.key === detectedCity) ? detectedCity : null;
  if (!city) {
    for (const p of PLACES) {
      const shortName = p.name.replace(/, CA$/, "").toLowerCase();
      if (q.includes(shortName) || q.includes(p.key.replace(/-/g, " "))) {
        city = p.key;
        break;
      }
    }
    if (!city && /\bsf\b/.test(q)) city = "san-francisco";
  }

  return {
    topic,
    topicLabel: topicLabelFor(topic),
    suggestedCity: city,
  };
}

export async function upsertSubscription(
  subscriber: string,
  channel: "web" | "linq",
  city: string,
  topic: SubscriptionTopic,
  cadence: SubscriptionCadence,
): Promise<SubscriptionRecord> {
  const query = await db();
  const rows = await query(
    `insert into subscriptions (subscriber, channel, city, topic, cadence, active)
     values ($1, $2, $3, $4, $5, true)
     on conflict (subscriber, city, topic)
     do update set cadence = excluded.cadence, active = true, created_at = now()
     returning id, city, topic, cadence, created_at`,
    [subscriber, channel, city, topic, cadence],
  );
  const r = rows[0];
  return {
    id: Number(r.id),
    city: String(r.city),
    cityName: placeNameFor(String(r.city)),
    topic: r.topic as SubscriptionTopic,
    topicLabel: topicLabelFor(r.topic as SubscriptionTopic),
    cadence: r.cadence as SubscriptionCadence,
    live311: isLive311City(String(r.city)),
    createdAt: new Date(String(r.created_at)).toISOString(),
  };
}

export async function listSubscriptions(subscriber: string): Promise<SubscriptionRecord[]> {
  const query = await db();
  const rows = await query(
    `select id, city, topic, cadence, created_at
     from subscriptions
     where subscriber = $1 and active = true
     order by created_at desc
     limit 20`,
    [subscriber],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    city: String(r.city),
    cityName: placeNameFor(String(r.city)),
    topic: r.topic as SubscriptionTopic,
    topicLabel: topicLabelFor(r.topic as SubscriptionTopic),
    cadence: r.cadence as SubscriptionCadence,
    live311: isLive311City(String(r.city)),
    createdAt: new Date(String(r.created_at)).toISOString(),
  }));
}

export async function cancelSubscription(subscriber: string, id: number): Promise<void> {
  const query = await db();
  await query(`update subscriptions set active = false where subscriber = $1 and id = $2`, [subscriber, id]);
}

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { "User-Agent": "civic-cataloger/0.1" }, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface Socrata311Config {
  domain: string;
  id: string;
  title: string;
  sourceUrl: string;
  dateField: string;
  categoryField: string;
  detailField: string;
  topicWhere: Record<SubscriptionTopic, string | null>;
}

const SOCRATA_311: Record<string, Socrata311Config> = {
  "san-francisco": {
    domain: "data.sf.gov",
    id: "vw6y-z8j6",
    title: "San Francisco 311 Cases",
    sourceUrl: "https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6",
    dateField: "requested_datetime",
    categoryField: "service_name",
    detailField: "service_subtype",
    topicWhere: {
      potholes: "(upper(service_name) like '%STREET DEFECT%' or upper(service_subtype) like '%POTHOLE%' or upper(service_subtype) like '%PAVEMENT%')",
      "illegal-dumping": "(upper(service_subtype) like '%DUMPING%' or upper(service_subtype) like '%BULKY%' or upper(service_subtype) like '%GARBAGE%')",
      "street-cleaning": "upper(service_name) like '%CLEANING%'",
      "city-digest": null,
    },
  },
  oakland: {
    domain: "data.oaklandca.gov",
    id: "quth-gb8e",
    title: "Oakland Call Center (OAK 311)",
    sourceUrl: "https://data.oaklandca.gov/Infrastructure/Service-requests-received-by-the-Oakland-Call-Cent/quth-gb8e",
    dateField: "datetimeinit",
    categoryField: "reqcategory",
    detailField: "description",
    topicWhere: {
      potholes: "(upper(description) like '%POTHOLE%' or upper(reqcategory) like '%STREET%')",
      "illegal-dumping": "(upper(reqcategory) like '%ILLDUMP%' or upper(description) like '%ILLEGAL DUMPING%')",
      "street-cleaning": "(upper(description) like '%CLEAN%' or upper(description) like '%SWEEP%' or upper(reqcategory) like '%GRAFFITI%')",
      "city-digest": null,
    },
  },
  berkeley: {
    domain: "data.cityofberkeley.info",
    id: "p88g-6gs2",
    title: "Berkeley 311 Cases",
    sourceUrl: "https://data.cityofberkeley.info/311/311-Cases/p88g-6gs2",
    dateField: "date_opened",
    categoryField: "case_request",
    detailField: "case_request",
    topicWhere: {
      potholes: "(upper(case_request) like '%POTHOLE%' or upper(case_request) like '%STREET%' or upper(case_request) like '%PAVEMENT%')",
      "illegal-dumping": "(upper(case_request) like '%DUMP%' or upper(case_request) like '%TRASH%' or upper(case_request) like '%LITTER%')",
      "street-cleaning": "(upper(case_request) like '%CLEAN%' or upper(case_request) like '%SWEEP%' or upper(case_request) like '%GRAFFITI%')",
      "city-digest": null,
    },
  },
};

function fmtShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Runs a direct zero-token live query to produce the latest daily/weekly digest preview. */
export async function buildLiveDigest(
  city: string,
  topic: SubscriptionTopic,
  cadence: SubscriptionCadence,
): Promise<DigestPreview> {
  const cityName = placeNameFor(city);
  const topicLabel = topicLabelFor(topic);
  const days = cadence === "daily" ? 1 : 7;

  const socrata = SOCRATA_311[city];
  if (socrata) {
    try {
      const latestUrl = `https://${socrata.domain}/resource/${socrata.id}.json?${new URLSearchParams({
        $select: `${socrata.dateField} as dt`,
        $where: `${socrata.dateField} IS NOT NULL`,
        $order: `${socrata.dateField} DESC`,
        $limit: "1",
      })}`;
      const latestRows = await fetchJson<{ dt?: string }[]>(latestUrl);
      const latestIso = latestRows[0]?.dt ?? new Date().toISOString();
      const endDate = new Date(latestIso);
      const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);
      const startIso = startDate.toISOString().slice(0, 19);
      const endIso = endDate.toISOString().slice(0, 19);

      const topicClause = socrata.topicWhere[topic];
      const dateClause = `${socrata.dateField} between '${startIso}' and '${endIso}'`;
      const where = topicClause ? `${dateClause} AND ${topicClause}` : dateClause;

      const countUrl = `https://${socrata.domain}/resource/${socrata.id}.json?${new URLSearchParams({
        $select: "count(*) as n",
        $where: where,
      })}`;
      const groupField = topic === "city-digest" ? socrata.categoryField : socrata.detailField;
      const topUrl = `https://${socrata.domain}/resource/${socrata.id}.json?${new URLSearchParams({
        $select: `${groupField} as label, count(*) as n`,
        $where: where,
        $group: groupField,
        $order: "n DESC",
        $limit: "3",
      })}`;

      const [countRows, topRows] = await Promise.all([
        fetchJson<{ n?: string }[]>(countUrl),
        fetchJson<{ label?: string; n?: string }[]>(topUrl),
      ]);

      const total = Number(countRows[0]?.n ?? 0);
      const breakdown = topRows
        .filter((r) => r.label)
        .map((r) => ({ label: String(r.label), count: Number(r.n ?? 0) }));
      const windowText = cadence === "daily" ? "Latest 24 hours" : "Latest 7 days";
      return {
        city,
        cityName,
        topic,
        topicLabel,
        cadence,
        live311: true,
        headline: `${total.toLocaleString()} ${topic === "city-digest" ? "311 cases" : topicLabel.toLowerCase() + " cases"} in ${cityName}`,
        periodLabel: `${windowText} ending ${fmtShortDate(latestIso)}`,
        breakdown,
        sourceTitle: socrata.title,
        sourceUrl: socrata.sourceUrl,
        dataAsOf: latestIso,
      };
    } catch {
      /* fall through to catalog summary if the portal is momentarily slow */
    }
  }

  if (city === "palo-alto") {
    try {
      const layer =
        topic === "illegal-dumping"
          ? "CitizenProblems_trash"
          : topic === "street-cleaning"
            ? "CitizenProblems_blight"
            : "CitizenProblems_road_2d7eeff842b541ec9b1b3d4fbf41d21d";
      const url = `https://services6.arcgis.com/evmyRZRrsopdeog7/arcgis/rest/services/${layer}/FeatureServer/0/query?where=1%3D1&returnCountOnly=true&f=json`;
      const data = await fetchJson<{ count?: number }>(url);
      const total = Number(data.count ?? 0);
      return {
        city,
        cityName,
        topic,
        topicLabel,
        cadence,
        live311: true,
        headline: `${total.toLocaleString()} reported ${topic === "illegal-dumping" ? "trash" : topic === "street-cleaning" ? "blight" : "road"} issues in Palo Alto`,
        periodLabel: `${cadence === "daily" ? "Daily" : "Weekly"} check of Palo Alto citizen reports`,
        breakdown: [],
        sourceTitle: "Palo Alto Citizen Problem Reports (GIS)",
        sourceUrl: "https://opengis.cityofpaloalto.org/OpenGisData/",
        dataAsOf: null,
      };
    } catch {
      /* fall through */
    }
  }

  // Fallback for San Jose and all other Bay Area cities: catalog dataset digest (0 AI tokens).
  const query = await db();
  const place = PLACES.find((p) => p.key === city);
  const sources = place ? place.sources : [city];
  const rows = await query(
    `select title, meta->>'sourceUrl' as url, meta->>'dataUpdatedAt' as updated
     from datasets
     where city = any($1)
     order by coalesce(meta->>'dataUpdatedAt', '') desc, title asc
     limit 4`,
    [sources],
  );
  const countRows = await query(`select count(*)::int as n from datasets where city = any($1)`, [sources]);
  const totalDatasets = Number(countRows[0]?.n ?? 0);

  return {
    city,
    cityName,
    topic,
    topicLabel,
    cadence,
    live311: city === "san-jose",
    headline:
      city === "san-jose"
        ? `San Jose 311 & open data watch active (${totalDatasets.toLocaleString()} datasets tracked)`
        : `${cityName} open-data digest (${totalDatasets.toLocaleString()} datasets tracked)`,
    periodLabel: `${cadence === "daily" ? "Daily" : "Weekly"} digest`,
    breakdown: rows.slice(0, 3).map((r) => ({ label: String(r.title), count: 1 })),
    sourceTitle: `${cityName} Open Data Portal`,
    sourceUrl: String(rows[0]?.url ?? "/catalog"),
    dataAsOf: rows[0]?.updated ? String(rows[0].updated) : null,
    note:
      city === "san-jose"
        ? "Tracks San Jose's 311 Service Request Data and portal updates."
        : `${cityName} does not publish a live 311 feed yet — this subscription tracks newly updated public datasets for ${cityName} instead.`,
  };
}
