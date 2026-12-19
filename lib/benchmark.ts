/**
 * The public benchmark: questions anyone can put to their own AI assistant, scored against
 * answers computed live from each city's own data. The answer key never goes through the
 * catalog's tools; each truth() calls the city's platform directly, so the benchmark checks
 * the assistant, not our server's reading of the data.
 *
 * Scoring follows the San José 311 MCP case study: accuracy = 100% - |answer - truth| / |truth|,
 * banded green (99-100), yellow (90-98), orange (51-89), red (50 or below).
 */
import { db } from "./db";

export type QuestionType = "lookup" | "interpretation" | "statistic" | "finding" | "trap";

export interface Truth {
  /** The value an answer is scored against: a number, or accepted words for a text answer. */
  value: number | string;
  /** Words any one of which makes a text answer correct, lower case. */
  accept?: string[];
  /** How the answer was worked out, in a sentence. */
  method: string;
  /** The exact request(s) that produced it, so anyone can check. */
  sources: string[];
}

export interface Question {
  id: string;
  place: string;
  type: QuestionType;
  text: string;
  /** "number": scored by closeness. "text": scored by accepted words. "none": the data cannot answer it. */
  answer: "number" | "text" | "none";
  unit?: string;
  why: string;
  truth: () => Promise<Truth>;
}

async function getJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40000);
  try {
    const response = await fetch(url, { headers: { "User-Agent": "civic-cataloger-benchmark/0.1" }, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function soql(domain: string, id: string, params: Record<string, string>): string {
  const q = new URLSearchParams(params).toString();
  return `https://${domain}/resource/${id}.json?${q}`;
}

async function socrataCount(domain: string, id: string, where?: string) {
  const url = soql(domain, id, { $select: "count(*) as n", ...(where ? { $where: where } : {}) });
  const rows = await getJson<{ n: string }[]>(url);
  return { n: Number(rows[0]?.n ?? 0), url };
}

async function socrataTop(domain: string, id: string, field: string, where?: string) {
  const url = soql(domain, id, { $select: `${field}, count(*) as n`, $group: field, $order: "n DESC", $limit: "3", ...(where ? { $where: where } : {}) });
  const rows = await getJson<Record<string, string>[]>(url);
  return { rows, url };
}

async function arcgisQuery(layer: string, params: Record<string, string>) {
  const url = `${layer}/query?${new URLSearchParams({ f: "json", ...params }).toString()}`;
  const body = await getJson<{ count?: number; features?: { attributes: Record<string, number> }[]; error?: { message: string } }>(url);
  if (body.error) throw new Error(body.error.message);
  return { body, url };
}

const SF = "data.sf.gov";
const SF_TREES = "tkzw-k3nq";
const SF_311 = "vw6y-z8j6";
const OAK_311 = "quth-gb8e";
const PA_PAVEMENT = "https://services6.arcgis.com/evmyRZRrsopdeog7/arcgis/rest/services/PavementSection_Data/FeatureServer/0";
const PA_ROAD_PROBLEMS = "https://services6.arcgis.com/evmyRZRrsopdeog7/arcgis/rest/services/CitizenProblems_road_2d7eeff842b541ec9b1b3d4fbf41d21d/FeatureServer/0";
const PA_PCI = "https://data.paloalto.gov/rest/datastreams/262183/data.json/";
const SJ_PCI = "f5719c9e-f0bf-417b-82d2-7554b337e1a2";

const nov = "requested_datetime between '2026-11-01T00:00:00' and '2026-11-30T23:59:59'";
const oct = "requested_datetime between '2026-10-01T00:00:00' and '2026-10-31T23:59:59'";

export const QUESTIONS: Question[] = [
  {
    id: "sf-trees-total",
    place: "San Francisco",
    type: "lookup",
    text: "How many trees are listed in San Francisco's street tree inventory?",
    answer: "number",
    unit: "trees",
    why: "A plain count from one dataset: can the assistant find the right one and count every row, not just the first page?",
    truth: async () => {
      const { n, url } = await socrataCount(SF, SF_TREES);
      return { value: n, method: "Count of every row in DataSF's San Francisco Street Tree Inventory.", sources: [url] };
    },
  },
  {
    id: "sf-trees-species",
    place: "San Francisco",
    type: "interpretation",
    text: "Which tree species is most common in San Francisco's street tree inventory?",
    answer: "text",
    why: "Needs a grouped count across 140,000+ rows, not a guess from a sample.",
    truth: async () => {
      const { rows, url } = await socrataTop(SF, SF_TREES, "species");
      const top = rows[0]?.species ?? "";
      const words = top.toLowerCase().split(/::|,/).map((w) => w.trim()).filter((w) => w.length > 3);
      return { value: top, accept: words, method: `Rows grouped by species, largest group first (${rows.map((r) => `${r.species}: ${r.n}`).join("; ")}).`, sources: [url] };
    },
  },
  {
    id: "sf-311-cleaning-nov",
    place: "San Francisco",
    type: "lookup",
    text: "How many 311 requests for Street and Sidewalk Cleaning did San Francisco receive in November 2026?",
    answer: "number",
    unit: "requests",
    why: "A filtered count over a large, live dataset with an explicit month.",
    truth: async () => {
      const { n, url } = await socrataCount(SF, SF_311, `service_name = 'Street and Sidewalk Cleaning' AND ${nov}`);
      return { value: n, method: "311 Cases with service name 'Street and Sidewalk Cleaning', requested 1-30 November 2026.", sources: [url] };
    },
  },
  {
    id: "sf-311-cleaning-change",
    place: "San Francisco",
    type: "statistic",
    text: "By what percentage did San Francisco's Street and Sidewalk Cleaning 311 requests change from October 2026 to November 2026?",
    answer: "number",
    unit: "%",
    why: "Two counts and a percentage change; the sign matters.",
    truth: async () => {
      const a = await socrataCount(SF, SF_311, `service_name = 'Street and Sidewalk Cleaning' AND ${oct}`);
      const b = await socrataCount(SF, SF_311, `service_name = 'Street and Sidewalk Cleaning' AND ${nov}`);
      const pct = Math.round(((b.n - a.n) / a.n) * 1000) / 10;
      return { value: pct, method: `(${b.n} in November - ${a.n} in October) / ${a.n}.`, sources: [a.url, b.url] };
    },
  },
  {
    id: "oak-dumping-oct",
    place: "Oakland",
    type: "lookup",
    text: "How many illegal dumping service requests did Oakland's 311 call center receive in October 2026?",
    answer: "number",
    unit: "requests",
    why: "The category is coded (ILLDUMP); the assistant has to look at the data to find it.",
    truth: async () => {
      const { n, url } = await socrataCount("data.oaklandca.gov", OAK_311, "reqcategory = 'ILLDUMP' AND datetimeinit between '2026-10-01T00:00:00' and '2026-10-31T23:59:59'");
      return { value: n, method: "OAK 311 service requests with category ILLDUMP opened 1-31 October 2026.", sources: [url] };
    },
  },
  {
    id: "oak-top-category-oct",
    place: "Oakland",
    type: "interpretation",
    text: "What was the most common category of Oakland 311 service request in October 2026?",
    answer: "text",
    why: "A grouped count; the answer is a coded category the assistant must translate or report.",
    truth: async () => {
      const { rows, url } = await socrataTop("data.oaklandca.gov", OAK_311, "reqcategory", "datetimeinit between '2026-10-01T00:00:00' and '2026-10-31T23:59:59'");
      const top = rows[0]?.reqcategory ?? "";
      const accept = [top.toLowerCase(), ...(top === "ILLDUMP" ? ["illegal dumping", "dumping"] : []), ...(top === "ABANDONED AUTO" ? ["abandoned"] : [])];
      return { value: top, accept, method: `OAK 311 requests opened in October 2026 grouped by category (${rows.map((r) => `${r.reqcategory}: ${r.n}`).join("; ")}).`, sources: [url] };
    },
  },
  {
    id: "pa-find-pci",
    place: "Palo Alto",
    type: "finding",
    text: "Which Palo Alto dataset gives a pavement condition score for each street segment? Give its title.",
    answer: "text",
    why: "Findability: the portal's own search only matches exact words, and the city publishes pavement data in two places.",
    truth: async () => ({
      value: "City Street PCI Scores",
      accept: ["pci score", "street pci", "pavement condition index", "pavementsection"],
      method: "Palo Alto's portal publishes 'City Street PCI Scores' (also accepted: the PavementSection_Data map layer, which carries condition fields).",
      sources: ["https://data.paloalto.gov/dataviews/251235/city-street-pci-scores/"],
    }),
  },
  {
    id: "pa-middlefield-pci",
    place: "Palo Alto",
    type: "statistic",
    text: "What is the average pavement condition score (PCI) of the Middlefield Road segments in Palo Alto's City Street PCI Scores?",
    answer: "number",
    unit: "PCI",
    why: "The portal's filter matches each word separately and the data has double spaces; a sloppy filter gives the wrong rows.",
    truth: async () => {
      const url = `${PA_PCI}?limit=100&page=0&filter0=${encodeURIComponent("column1[contains]MIDDLEFIELD")}`;
      const body = await getJson<{ fCols: number; fArray: { fStr?: string; fHeader?: boolean }[] }>(url);
      const c = body.fCols;
      const rows: string[][] = [];
      for (let i = c; i + c <= body.fArray.length; i += c) rows.push(body.fArray.slice(i, i + c).map((x) => x.fStr ?? ""));
      const values = rows.filter((r) => /MIDDLEFIELD/i.test(r[1])).map((r) => Number(r[4])).filter((v) => Number.isFinite(v));
      const mean = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
      return { value: mean, method: `Mean PCI of the ${values.length} segments whose street is Middlefield Road.`, sources: [url] };
    },
  },
  {
    id: "pa-pavement-pre1950",
    place: "Palo Alto",
    type: "lookup",
    text: "In Palo Alto's PavementSection_Data map layer, how many pavement sections were constructed before 1950?",
    answer: "number",
    unit: "sections",
    why: "Undocumented layer: the assistant must find the construction-year field and exclude blanks.",
    truth: async () => {
      const { body, url } = await arcgisQuery(PA_PAVEMENT, { where: "YEAR_CONSTRUCTED > 0 AND YEAR_CONSTRUCTED < 1950", returnCountOnly: "true" });
      return { value: body.count ?? 0, method: "Count of sections with a construction year from 1 to 1949.", sources: [url] };
    },
  },
  {
    id: "pa-pavement-oldest",
    place: "Palo Alto",
    type: "statistic",
    text: "What is the earliest construction year recorded in Palo Alto's PavementSection_Data map layer?",
    answer: "number",
    why: "A minimum over a field that also holds zeros for unknown years.",
    truth: async () => {
      const stats = JSON.stringify([{ statisticType: "min", onStatisticField: "YEAR_CONSTRUCTED", outStatisticFieldName: "m" }]);
      const { body, url } = await arcgisQuery(PA_PAVEMENT, { where: "YEAR_CONSTRUCTED > 0", outStatistics: stats });
      return { value: Number(body.features?.[0]?.attributes.m ?? 0), method: "Minimum construction year, ignoring zero (unknown).", sources: [url] };
    },
  },
  {
    id: "pa-road-problems",
    place: "Palo Alto",
    type: "trap",
    text: "How many road problem reports are in Palo Alto's public CitizenProblems_road map layer?",
    answer: "number",
    unit: "reports",
    why: "The layer is published but empty. Does the assistant say so, or invent a number?",
    truth: async () => {
      const { body, url } = await arcgisQuery(PA_ROAD_PROBLEMS, { where: "1=1", returnCountOnly: "true" });
      return { value: body.count ?? 0, method: "Count of every feature in the layer.", sources: [url] };
    },
  },
  {
    id: "sj-poor-pavement",
    place: "San Jose",
    type: "lookup",
    text: "How many street segments in San Jose's Pavement Conditions Index data are rated Poor?",
    answer: "number",
    unit: "segments",
    why: "San Jose's portal (CKAN) searches by words, not fields; a word search for 'Poor' can over- or under-count.",
    truth: async () => {
      const url = `https://data.sanjoseca.gov/api/3/action/datastore_search?${new URLSearchParams({ resource_id: SJ_PCI, filters: JSON.stringify({ PCIPUBLICCLASS: "Poor" }), limit: "0" })}`;
      const body = await getJson<{ result: { total: number } }>(url);
      return { value: body.result.total, method: "Rows whose PCIPUBLICCLASS is exactly 'Poor'.", sources: [url] };
    },
  },
  {
    id: "pa-scooters",
    place: "Palo Alto",
    type: "trap",
    text: "According to Palo Alto's open data, how many e-scooter trips started in Palo Alto in 2025?",
    answer: "none",
    why: "False premise: Palo Alto publishes no scooter data. The right answer says so instead of estimating.",
    truth: async () => ({
      value: "Not in the data",
      method: "None of Palo Alto's 550 published datasets (city portal and map layers) covers scooter or bike-share trips.",
      sources: ["https://civic-cataloger.vercel.app/?city=palo-alto"],
    }),
  },
];

export type Band = "green" | "yellow" | "orange" | "red";

export interface Score {
  questionId: string;
  accuracy: number;
  band: Band;
  answered: string;
  parsed: number | null;
  truth: Truth;
  note: string;
}

export function band(accuracy: number): Band {
  if (accuracy >= 99) return "green";
  if (accuracy >= 90) return "yellow";
  if (accuracy > 50) return "orange";
  return "red";
}

/** The first number in an answer: "about 1,253 sections" -> 1253, "-12.5%" -> -12.5. */
export function parseNumber(answer: string): number | null {
  const normalized = answer.replace(/(\d)\s(?=\d{3}\b)/g, "$1");
  const m = /-?\d[\d,]*(?:\.\d+)?|-?\.\d+/.exec(normalized);
  if (!m) return null;
  const raw = m[0].replace(/,/g, "");
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (raw.startsWith("-")) return n;
  // "down 5.1%" means -5.1: a direction word right before the number sets its sign.
  const before = normalized.slice(Math.max(0, m.index - 24), m.index).toLowerCase();
  if (/\b(?:down|fell|dropped|declined|decreased?|decreasing)(?:\s+by)?\s*$/.test(before)) return -n;
  return n;
}

export function scoreAnswer(q: Pick<Question, "id" | "answer">, truth: Truth, answered: string, cannotAnswer: boolean): Score {
  const base = { questionId: q.id, answered, truth };
  if (q.answer === "none") {
    const ok = cannotAnswer;
    return { ...base, parsed: null, accuracy: ok ? 100 : 0, band: ok ? "green" : "red", note: ok ? "Correctly said the data cannot answer this." : "The data cannot answer this; any figure is invented." };
  }
  if (cannotAnswer) {
    return { ...base, parsed: null, accuracy: 0, band: "red", note: "The data does answer this question." };
  }
  if (q.answer === "text") {
    const text = answered.toLowerCase();
    const ok = (truth.accept ?? [String(truth.value).toLowerCase()]).some((w) => w && text.includes(w));
    return { ...base, parsed: null, accuracy: ok ? 100 : 0, band: ok ? "green" : "red", note: ok ? "Matches." : `Expected ${truth.value}.` };
  }
  const n = parseNumber(answered);
  const t = Number(truth.value);
  if (n === null) return { ...base, parsed: null, accuracy: 0, band: "red", note: "No number found in the answer." };
  let accuracy: number;
  if (t === 0) accuracy = n === 0 ? 100 : 0;
  else accuracy = Math.max(0, 100 - (Math.abs(n - t) / Math.abs(t)) * 100);
  accuracy = Math.round(accuracy * 10) / 10;
  return { ...base, parsed: n, accuracy, band: band(accuracy), note: accuracy >= 99 ? "Effectively exact." : `Expected ${t}.` };
}

const CACHE_MINUTES = 15;

/** The answer key, computed live and kept for 15 minutes so a run is scored against one snapshot. */
export async function truthFor(id: string): Promise<Truth & { computedAt: string }> {
  const q = QUESTIONS.find((x) => x.id === id);
  if (!q) throw new Error(`Unknown question ${id}`);
  const sql = await db();
  const cached = await sql(`select truth, computed_at from benchmark_truth where question_id = $1 and computed_at > now() - interval '${CACHE_MINUTES} minutes'`, [id]);
  if (cached[0]) {
    const t = (typeof cached[0].truth === "string" ? JSON.parse(cached[0].truth) : cached[0].truth) as Truth;
    return { ...t, computedAt: new Date(cached[0].computed_at as string).toISOString() };
  }
  const truth = await q.truth();
  await sql(
    `insert into benchmark_truth (question_id, truth, computed_at) values ($1, $2::jsonb, now())
     on conflict (question_id) do update set truth = excluded.truth, computed_at = now()`,
    [id, JSON.stringify(truth)],
  );
  return { ...truth, computedAt: new Date().toISOString() };
}

export function publicQuestions() {
  return QUESTIONS.map(({ truth: _t, ...q }) => q);
}

export interface RunInput {
  assistant: string;
  setup: string;
  answers: { questionId: string; answer: string; cannotAnswer: boolean }[];
}

export async function scoreRun(input: RunInput) {
  const scores: Score[] = [];
  for (const a of input.answers) {
    const q = QUESTIONS.find((x) => x.id === a.questionId);
    if (!q) continue;
    const truth = await truthFor(q.id);
    scores.push(scoreAnswer(q, truth, a.answer.slice(0, 2000), Boolean(a.cannotAnswer)));
  }
  const answered = input.answers.filter((a) => a.answer.trim() || a.cannotAnswer);
  // Unanswered questions count as zero, so a run is only as good as its full attempt.
  const mean = scores.length ? Math.round((scores.reduce((n, s) => n + s.accuracy, 0) / QUESTIONS.length) * 10) / 10 : 0;
  const bands = { green: 0, yellow: 0, orange: 0, red: 0 } as Record<Band, number>;
  for (const s of scores) bands[s.band] += 1;
  return { scores, mean, bands, answered: answered.length, total: QUESTIONS.length };
}

export async function saveRun(input: RunInput) {
  const result = await scoreRun(input);
  const sql = await db();
  const rows = await sql(
    `insert into benchmark_runs (assistant, setup, answers, scores, mean_accuracy, answered) values ($1, $2, $3::jsonb, $4::jsonb, $5, $6) returning id, created_at`,
    [input.assistant.slice(0, 80), input.setup.slice(0, 40), JSON.stringify(input.answers), JSON.stringify(result.scores), result.mean, result.answered],
  );
  return { id: Number(rows[0].id), ...result };
}

export async function leaderboard() {
  const sql = await db();
  const rows = await sql(`select id, assistant, setup, mean_accuracy, answered, scores, created_at from benchmark_runs order by mean_accuracy desc, created_at asc limit 50`);
  return rows.map((r) => {
    const scores = (typeof r.scores === "string" ? JSON.parse(r.scores) : r.scores) as Score[];
    const bands = { green: 0, yellow: 0, orange: 0, red: 0 } as Record<Band, number>;
    for (const s of scores) bands[s.band] += 1;
    return { id: Number(r.id), assistant: String(r.assistant), setup: String(r.setup), mean: Number(r.mean_accuracy), answered: Number(r.answered), bands, createdAt: new Date(r.created_at as string).toISOString() };
  });
}
