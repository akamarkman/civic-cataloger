/**
 * Zero-token 311, earthquake, weather-alert, and city-data subscriptions + live digest builder.
 *
 * Detecting when to suggest a subscription and generating the daily/weekly digest both run
 * directly in code against public APIs (Socrata 311, ArcGIS, USGS, NWS) and our catalog DB --
 * zero AI tokens.
 */
import { db } from "./db";
import { PLACES } from "./portals";

export type SubscriptionTopic =
  | "potholes"
  | "illegal-dumping"
  | "street-cleaning"
  | "abandoned-vehicles"
  | "encampments"
  | "graffiti"
  | "storm-drains"
  | "streetlights-trees"
  | "earthquakes"
  | "weather-alerts"
  | "city-digest";

export type SubscriptionCadence = "daily" | "weekly";

export interface TopicInfo {
  id: SubscriptionTopic;
  label: string;
  regional?: boolean;
}

export const SUBSCRIPTION_TOPICS: TopicInfo[] = [
  { id: "potholes", label: "Potholes & road damage" },
  { id: "illegal-dumping", label: "Illegal dumping & trash" },
  { id: "street-cleaning", label: "Street & sidewalk cleaning" },
  { id: "abandoned-vehicles", label: "Abandoned vehicles & parking" },
  { id: "encampments", label: "Encampments" },
  { id: "graffiti", label: "Graffiti" },
  { id: "storm-drains", label: "Storm drains, flooding & sewers" },
  { id: "streetlights-trees", label: "Streetlights out & fallen trees" },
  { id: "earthquakes", label: "Bay Area earthquakes (USGS)", regional: true },
  { id: "weather-alerts", label: "Storm, wind & flood alerts (NWS)", regional: true },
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

/** Pure keyword detector (0 AI tokens): suggests a 311, hazard, or digest subscription when relevant. */
export function detectSubscriptionSuggestion(question: string, detectedCity: string | null): SubscriptionSuggestion | null {
  const q = question.toLowerCase();
  let topic: SubscriptionTopic | null = null;

  if (/\b(earthquake|earthquakes|quake|quakes|seismic|tremor|aftershock)\b/i.test(q)) {
    topic = "earthquakes";
  } else if (/\b(power\s+outage|outage|outages|blackout|storm\s+alert|flood\s+warning|weather\s+alert|wind\s+advisory|red\s+flag|heat\s+advisory)\b/i.test(q)) {
    topic = "weather-alerts";
  } else if (/\b(pothole|potholes|pavement|road\s+(damage|problem|repair|condition)|street\s+segment|resurfac)/i.test(q)) {
    topic = "potholes";
  } else if (/\b(illegal\s+dump|dumping|bulky\s+item|abandoned\s+trash|litter|garbage|mattress|trash\s+complaint)/i.test(q)) {
    topic = "illegal-dumping";
  } else if (/\b(abandoned\s+(vehicles?|cars?|autos?)|parking\s+enforcement|blocked\s+driveways?|towed|parking\s+complaints?)\b/i.test(q)) {
    topic = "abandoned-vehicles";
  } else if (/\b(encampments?|homeless\s+camps?|tent\s+camps?)\b/i.test(q)) {
    topic = "encampments";
  } else if (/\b(graffiti|tagging|vandalism)\b/i.test(q)) {
    topic = "graffiti";
  } else if (/\b(storm\s+drains?|flooding|sewers?|drainage|clogged\s+drains?|catch\s+basins?)\b/i.test(q)) {
    topic = "storm-drains";
  } else if (/\b(streetlights?|street\s+lights?|traffic\s+lights?|fallen\s+trees?|broken\s+branch(es)?|tree\s+(maintenance|pruning|down)|electrical\s+hazards?)\b/i.test(q)) {
    topic = "streetlights-trees";
  } else if (/\b(street\s+(and\s+sidewalk\s+)?cleaning|sidewalk\s+cleaning|street\s+sweep)/i.test(q)) {
    topic = "street-cleaning";
  } else if (/\b(311|subscribe|subscription|alert|alerts|weekly|daily|digest|notify|notifications|watch)\b/i.test(q)) {
    topic = "city-digest";
  }

  if (!topic) return null;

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

  // Regional hazard feeds work across the whole Bay Area; default city to bay-area if none named.
  if (!city && (topic === "earthquakes" || topic === "weather-alerts")) {
    city = PLACES.some((p) => p.key === "bay-area") ? "bay-area" : null;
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
  chatId?: string | null,
): Promise<SubscriptionRecord> {
  const query = await db();
  const rows = await query(
    `insert into subscriptions (subscriber, channel, city, topic, cadence, active, chat_id)
     values ($1, $2, $3, $4, $5, true, $6)
     on conflict (subscriber, city, topic)
     do update set
       cadence = excluded.cadence,
       active = true,
       chat_id = coalesce(excluded.chat_id, subscriptions.chat_id),
       created_at = now()
     returning id, city, topic, cadence, created_at`,
    [subscriber, channel, city, topic, cadence, chatId ?? null],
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

export async function cancelAllSubscriptions(subscriber: string): Promise<number> {
  const query = await db();
  const rows = await query(
    `update subscriptions set active = false where subscriber = $1 and active = true returning id`,
    [subscriber],
  );
  return rows.length;
}

export interface DueLinqSubscription {
  id: number;
  subscriber: string;
  chatId: string;
  city: string;
  topic: SubscriptionTopic;
  cadence: SubscriptionCadence;
}

/** Active Linq text subscriptions due for their next daily (20h+) or weekly (6d+) digest. */
export async function listDueLinqSubscriptions(now: Date = new Date()): Promise<DueLinqSubscription[]> {
  const query = await db();
  const dailyCutoff = new Date(now.getTime() - 20 * 60 * 60 * 1000).toISOString();
  const weeklyCutoff = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000).toISOString();
  const rows = await query(
    `select id, subscriber, chat_id, city, topic, cadence
     from subscriptions
     where channel = 'linq'
       and active = true
       and chat_id is not null
       and (
         (cadence = 'daily' and (last_sent_at is null or last_sent_at < $1::timestamptz))
         or
         (cadence = 'weekly' and (last_sent_at is null or last_sent_at < $2::timestamptz))
       )
     order by id asc
     limit 100`,
    [dailyCutoff, weeklyCutoff],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    subscriber: String(r.subscriber),
    chatId: String(r.chat_id),
    city: String(r.city),
    topic: r.topic as SubscriptionTopic,
    cadence: r.cadence === "daily" ? "daily" : "weekly",
  }));
}

export async function markSubscriptionSent(id: number): Promise<void> {
  const query = await db();
  await query(`update subscriptions set last_sent_at = now() where id = $1`, [id]);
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
    const res = await fetch(url, { headers: { "User-Agent": "civic-cataloger/0.1 (public-data)" }, signal: controller.signal });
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
  topicWhere: Partial<Record<SubscriptionTopic, string | null>>;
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
      "abandoned-vehicles": "(upper(service_name) like '%PARKING%' or upper(service_name) like '%ABANDONED%')",
      encampments: "upper(service_name) like '%ENCAMPMENT%'",
      graffiti: "upper(service_name) like '%GRAFFITI%'",
      "storm-drains": "(upper(service_name) like '%SEWER%' or upper(service_subtype) like '%FLOOD%' or upper(service_subtype) like '%CATCH BASIN%')",
      "streetlights-trees": "(upper(service_name) like '%TREE%' or upper(service_name) like '%STREETLIGHT%' or upper(service_name) like '%LIGHT%')",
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
      "street-cleaning": "(upper(description) like '%CLEAN%' or upper(description) like '%SWEEP%')",
      "abandoned-vehicles": "(upper(reqcategory) like '%ABANDONED AUTO%' or upper(reqcategory) like '%PARKING%')",
      encampments: "(upper(reqcategory) like '%HOMELESS%' or upper(description) like '%ENCAMPMENT%')",
      graffiti: "upper(reqcategory) like '%GRAFFITI%'",
      "storm-drains": "(upper(reqcategory) like '%DRAINAGE%' or upper(reqcategory) like '%SEWER%' or upper(description) like '%FLOOD%')",
      "streetlights-trees": "(upper(reqcategory) like '%ELECTRICAL%' or upper(reqcategory) like '%TREE%' or upper(description) like '%LIGHT%')",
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
      "illegal-dumping": "(upper(case_request) like '%DUMP%' or upper(case_request) like '%MATTRESS%' or upper(case_request) like '%TRASH%')",
      "street-cleaning": "(upper(case_request) like '%CLEAN%' or upper(case_request) like '%SWEEP%')",
      "abandoned-vehicles": "(upper(case_request) like '%ABANDONED VEHICLE%' or upper(case_request) like '%PARKING%')",
      encampments: "upper(case_request) like '%ENCAMPMENT%'",
      graffiti: "upper(case_request) like '%GRAFFITI%'",
      "storm-drains": "(upper(case_request) like '%STORM DRAIN%' or upper(case_request) like '%SEWER%' or upper(case_request) like '%FLOOD%')",
      "streetlights-trees": "(upper(case_request) like '%STREET LIGHT%' or upper(case_request) like '%TREE%' or upper(case_request) like '%BRANCH%')",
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

  // 1. USGS Bay Area Earthquakes (live, free, all 34 Bay Area cities)
  if (topic === "earthquakes") {
    try {
      const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
      const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=${start}&minmagnitude=1.5&minlatitude=36.8&maxlatitude=38.9&minlongitude=-123.1&maxlongitude=-121.2&orderby=magnitude&limit=20`;
      const data = await fetchJson<{
        features?: { properties?: { mag?: number; place?: string; time?: number } }[];
      }>(url);
      const feats = data.features ?? [];
      const top = feats.slice(0, 3).map((f) => ({
        label: `M${(f.properties?.mag ?? 0).toFixed(1)} — ${f.properties?.place ?? "Bay Area"}`,
        count: 1,
      }));
      const latestMs = feats[0]?.properties?.time;
      return {
        city,
        cityName,
        topic,
        topicLabel,
        cadence,
        live311: false,
        headline:
          feats.length > 0
            ? `${feats.length} Bay Area earthquake${feats.length === 1 ? "" : "s"} (M1.5+)`
            : "No Bay Area earthquakes M1.5+ reported",
        periodLabel: cadence === "daily" ? "Latest 24 hours · USGS real-time feed" : "Latest 7 days · USGS real-time feed",
        breakdown: top,
        sourceTitle: "USGS Earthquake Hazards Program",
        sourceUrl: "https://earthquake.usgs.gov/earthquakes/map/",
        dataAsOf: latestMs ? new Date(latestMs).toISOString() : new Date().toISOString(),
      };
    } catch {
      /* fall through */
    }
  }

  // 2. NWS Bay Area Storm, Wind & Flood Alerts (live, free, all 34 Bay Area cities)
  if (topic === "weather-alerts") {
    try {
      const url = "https://api.weather.gov/alerts/active?zone=CAZ006,CAZ508,CAZ509,CAZ513,CAZ506,CAZ505";
      const data = await fetchJson<{
        features?: { properties?: { event?: string; areaDesc?: string; headline?: string } }[];
      }>(url);
      const feats = data.features ?? [];
      const seen = new Set<string>();
      const breakdown: { label: string; count: number }[] = [];
      for (const f of feats) {
        const ev = f.properties?.event;
        if (!ev || seen.has(ev)) continue;
        seen.add(ev);
        const area = (f.properties?.areaDesc ?? "").split(";")[0]?.trim();
        breakdown.push({ label: area ? `${ev} (${area})` : ev, count: 1 });
        if (breakdown.length >= 3) break;
      }
      return {
        city,
        cityName,
        topic,
        topicLabel,
        cadence,
        live311: false,
        headline:
          feats.length > 0
            ? `${feats.length} active Bay Area weather/hazard alert${feats.length === 1 ? "" : "s"}`
            : "No active Bay Area weather or storm alerts right now",
        periodLabel: "Live National Weather Service feed (SF Bay Area)",
        breakdown,
        sourceTitle: "National Weather Service — Bay Area",
        sourceUrl: "https://www.weather.gov/mtr/",
        dataAsOf: new Date().toISOString(),
        note: "PG&E does not publish an open outage API; this tracks official NWS wind, storm, and flood alerts that drive Bay Area outages.",
      };
    } catch {
      /* fall through */
    }
  }

  // 3. Socrata live 311 feeds (San Francisco, Oakland, Berkeley)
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

      const topicClause = socrata.topicWhere[topic] ?? null;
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

  // 4. Palo Alto ArcGIS citizen problem layers
  if (city === "palo-alto") {
    try {
      const layer =
        topic === "illegal-dumping"
          ? "CitizenProblems_trash"
          : topic === "street-cleaning" || topic === "graffiti" || topic === "encampments"
            ? "CitizenProblems_blight"
            : topic === "streetlights-trees"
              ? "CitizenProblems_parktree"
              : topic === "storm-drains"
                ? "CitizenProblems_utility"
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
        headline: `${total.toLocaleString()} reported ${topicLabel.toLowerCase()} issues in Palo Alto`,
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

  // 5. Fallback for San Jose and all other Bay Area cities: catalog dataset digest (0 AI tokens).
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

const CITY_SHORTHANDS: Array<[RegExp, string]> = [
  [/\bsf\b/i, "san-francisco"],
  [/\bsj\b/i, "san-jose"],
  [/\boak\b/i, "oakland"],
  [/\bberk\b/i, "berkeley"],
  [/\bpa\b/i, "palo-alto"],
];

const TOPIC_SHORT_COMMANDS: Record<SubscriptionTopic, string> = {
  potholes: "potholes",
  "illegal-dumping": "dumping",
  "street-cleaning": "street cleaning",
  "abandoned-vehicles": "abandoned cars",
  encampments: "encampments",
  graffiti: "graffiti",
  "storm-drains": "storm drains",
  "streetlights-trees": "streetlights",
  earthquakes: "earthquakes",
  "weather-alerts": "weather alerts",
  "city-digest": "311",
};

/** Short human-readable SUBSCRIBE text command for a city, topic, and cadence. */
export function buildSubscribeTextCommand(
  city: string,
  topic: SubscriptionTopic,
  cadence: SubscriptionCadence,
): string {
  const topicWord = TOPIC_SHORT_COMMANDS[topic] ?? topic;
  if (topic === "earthquakes" || topic === "weather-alerts") {
    return `SUBSCRIBE ${topicWord} ${cadence}`;
  }
  const cityLabel = city === "san-francisco" ? "SF" : placeNameFor(city);
  return `SUBSCRIBE ${cityLabel} ${topicWord} ${cadence}`;
}

export type ParsedTextSubscriptionCommand =
  | { action: "subscribe"; city: string; topic: SubscriptionTopic; cadence: SubscriptionCadence }
  | { action: "list" }
  | { action: "unsubscribe" }
  | { action: "help" };

/** Parses SUBSCRIBE / ALERTS / UNSUBSCRIBE text commands with zero AI tokens. */
export function parseTextSubscriptionCommand(raw: string): ParsedTextSubscriptionCommand | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^(unsubscribe|alerts?\s+off|stop\s+alerts?|pause(\s+alerts?)?|mute(\s+alerts?)?|off)\b/i.test(trimmed)) {
    return { action: "unsubscribe" };
  }
  if (/^(my\s+)?(alerts|subscriptions)\s*[.?!]?$/i.test(trimmed)) {
    return { action: "list" };
  }
  if (!/^(subscribe|sub|alert|alerts)\b/i.test(trimmed)) {
    return null;
  }

  const rest = trimmed.replace(/^(subscribe|sub|alert|alerts)\b/i, "").trim();
  if (!rest) return { action: "help" };

  const cadence: SubscriptionCadence = /\bdaily\b/i.test(rest) ? "daily" : "weekly";
  const lower = rest.toLowerCase();

  let topic: SubscriptionTopic | null = null;
  for (const t of SUBSCRIPTION_TOPICS) {
    if (lower.includes(t.id) || lower.includes(t.id.replace(/-/g, " "))) {
      topic = t.id;
      break;
    }
  }
  if (!topic) {
    if (/\b(quakes?|earthquakes?|seismic)\b/i.test(rest)) topic = "earthquakes";
    else if (/\b(hazards?|weather|storms?|wind|flood\s+alert)\b/i.test(rest)) topic = "weather-alerts";
  }
  if (!topic) {
    const detected = detectSubscriptionSuggestion(rest, null);
    if (detected) topic = detected.topic;
  }
  if (!topic) {
    if (/\b(dumping|trash|garbage)\b/i.test(rest)) topic = "illegal-dumping";
    else if (/\b(clean|cleaning|sweep)\b/i.test(rest)) topic = "street-cleaning";
    else if (/\b(cars?|vehicles?|parking)\b/i.test(rest)) topic = "abandoned-vehicles";
    else if (/\b(drains?|flood|sewer)\b/i.test(rest)) topic = "storm-drains";
    else if (/\b(lights?|trees?)\b/i.test(rest)) topic = "streetlights-trees";
  }

  let city: string | null = null;
  for (const p of PLACES) {
    const shortName = p.name.replace(/, CA$/, "").toLowerCase();
    if (lower.includes(shortName) || lower.includes(p.key.replace(/-/g, " "))) {
      city = p.key;
      break;
    }
  }
  if (!city) {
    for (const [re, key] of CITY_SHORTHANDS) {
      if (re.test(rest)) {
        city = key;
        break;
      }
    }
  }

  if (!city && (topic === "earthquakes" || topic === "weather-alerts")) {
    city = PLACES.some((p) => p.key === "bay-area") ? "bay-area" : "san-francisco";
  }
  if (!city && !topic) return { action: "help" };
  if (!city) city = "san-francisco";
  if (!topic) topic = "city-digest";

  return { action: "subscribe", city, topic, cadence };
}

/** Formats a live digest into crisp plain text suitable for iMessage / SMS. */
export function formatDigestForText(digest: DigestPreview, prefix?: string): string {
  const lines: string[] = [];
  if (prefix) lines.push(prefix);
  lines.push(`${digest.headline} (${digest.periodLabel})`);
  if (digest.breakdown.length > 0) {
    const top = digest.breakdown.slice(0, 3).map((b) =>
      digest.live311 ? `- ${b.label}: ${b.count.toLocaleString()}` : `- ${b.label}`,
    );
    lines.push(...top);
  }
  if (digest.note) lines.push(digest.note);
  if (digest.sourceUrl.startsWith("http")) {
    lines.push(`Source: ${digest.sourceUrl}`);
  }
  lines.push("Reply ALERTS OFF to turn off alerts.");
  return lines.join("\n");
}

/** Handles SUBSCRIBE / ALERTS / ALERTS OFF commands on the Linq text line (0 AI tokens). */
export async function handleLinqSubscriptionCommand(
  subscriber: string,
  chatId: string,
  text: string,
): Promise<string | null> {
  const cmd = parseTextSubscriptionCommand(text);
  if (!cmd) return null;

  if (cmd.action === "help") {
    return [
      "To get automatic 311 & Bay Area hazard updates, text:",
      '- "SUBSCRIBE SF potholes weekly"',
      '- "SUBSCRIBE Oakland dumping daily"',
      '- "SUBSCRIBE earthquakes daily"',
      "Reply ALERTS to view yours or ALERTS OFF to turn them off.",
    ].join("\n");
  }

  if (cmd.action === "unsubscribe") {
    const count = await cancelAllSubscriptions(subscriber);
    return count > 0
      ? `Turned off ${count} alert${count === 1 ? "" : "s"}. You can still ask questions anytime, or text SUBSCRIBE to restart.`
      : "You don't have any active alerts right now.";
  }

  if (cmd.action === "list") {
    const active = await listSubscriptions(subscriber);
    if (active.length === 0) {
      return 'No active alerts yet. Try texting "SUBSCRIBE SF potholes weekly" or "SUBSCRIBE earthquakes daily".';
    }
    const items = active.map((s) => `- ${s.cityName}: ${s.topicLabel} (${s.cadence})`);
    return ["Your active alerts:", ...items, "Reply ALERTS OFF to turn all alerts off."].join("\n");
  }

  const saved = await upsertSubscription(subscriber, "linq", cmd.city, cmd.topic, cmd.cadence, chatId);
  const digest = await buildLiveDigest(saved.city, saved.topic, saved.cadence);
  await markSubscriptionSent(saved.id);
  const header = `Subscribed (${saved.cadence}) to ${saved.cityName} — ${saved.topicLabel}. Here is your latest update:`;
  return formatDigestForText(digest, header);
}
