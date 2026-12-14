/**
 * Searching what the server has already saved: every harvested dataset's title, the city's
 * description, category and tags, and anything an AI wrote about it. City portals only
 * match exact words, so this is what lets "potholes" find a pavement dataset.
 */
import { db } from "./db";
import type { DatasetMeta } from "./types";

const STOPWORDS = new Set([
  "the", "and", "for", "about", "data", "dataset", "datasets", "city", "with", "from", "that", "this",
  "what", "where", "which", "are", "how", "many", "show", "find", "list", "all", "any", "our",
]);

/**
 * Plural endings off, down to a stem that is a substring of both forms, because matching is
 * by substring: "potholes" becomes "pothole", "salaries" becomes "salar" (matches "salary").
 */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("y")) return word.slice(0, -1);
  if (word.length > 4 && /(ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

export function queryWords(query: string): string[] {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map(stem);
  return [...new Set(words)];
}

/**
 * Everyday words mapped to the words city portals tend to use. Small on purpose: it only
 * runs when a search finds nothing, and every suggestion is shown as a suggestion.
 */
const RELATED: Record<string, string[]> = {
  pothole: ["pavement", "street", "road", "paving"],
  road: ["street", "pavement", "traffic"],
  street: ["pavement", "road", "sidewalk"],
  sidewalk: ["sidewalk", "curb", "pedestrian"],
  infrastructure: ["pavement", "storm drain", "sewer", "street", "capital project"],
  crime: ["police", "incident", "arrest", "calls for service"],
  police: ["police", "incident", "arrest"],
  trash: ["solid waste", "recycling", "refuse", "garbage"],
  garbage: ["solid waste", "recycling", "refuse"],
  tree: ["tree", "urban forest", "canopy"],
  housing: ["housing", "rent", "affordable", "residential"],
  rent: ["rent", "housing", "eviction"],
  budget: ["budget", "expenditure", "revenue", "finance"],
  spending: ["expenditure", "budget", "payment", "vendor"],
  salary: ["salaries", "compensation", "wage", "employee"],
  pay: ["salaries", "compensation", "wage"],
  "311": ["service request", "problem report", "complaint"],
  complaint: ["service request", "problem report", "311"],
  park: ["park", "recreation", "open space", "trail"],
  water: ["water", "storm drain", "sewer", "utilities"],
  flood: ["storm drain", "flood", "creek"],
  power: ["electric", "utilities", "energy"],
  electricity: ["electric", "utilities", "energy"],
  bike: ["bicycle", "bike", "bikeway"],
  parking: ["parking", "permit", "garage", "meter"],
  crash: ["collision", "traffic", "accident"],
  accident: ["collision", "traffic", "crash"],
  traffic: ["traffic", "collision", "signal", "count"],
  fire: ["fire", "emergency", "ems"],
  permit: ["permit", "building", "planning"],
  zoning: ["zoning", "land use", "parcel"],
  transit: ["transit", "bus", "shuttle", "rail"],
  bus: ["transit", "bus", "shuttle"],
  school: ["school", "education", "student"],
  library: ["library", "circulation", "branch"],
  noise: ["noise", "complaint", "nuisance"],
  homeless: ["homeless", "encampment", "shelter"],
  restaurant: ["restaurant", "food", "health inspection"],
  covid: ["covid", "coronavirus", "health"],
  election: ["election", "voter", "ballot"],
};

const RELATED_BY_STEM = new Map(Object.entries(RELATED).map(([k, v]) => [stem(k), v]));

export function relatedWords(query: string): string[] {
  const out = new Set<string>();
  for (const w of queryWords(query)) for (const r of RELATED_BY_STEM.get(w) ?? []) out.add(r);
  for (const w of queryWords(query)) out.delete(w);
  return [...out];
}

/**
 * The city's description with portal boilerplate removed. DataSF starts many descriptions
 * with update notices ("Note 9/9/2026: ...") before its "A. SUMMARY" section.
 */
export function cleanDescription(text: string | null | undefined): string | null {
  if (!text) return null;
  let t = text.replace(/\r/g, "");
  const summary = /A\.\s*SUMMARY\s*\n?([\s\S]*?)(?:\n\s*B\.\s+[A-Z][A-Z ]+|$)/.exec(t);
  if (summary && summary[1].trim()) t = summary[1];
  else {
    const paragraphs = t.split(/\n\s*\n/);
    while (paragraphs.length > 1 && /^\s*(\[?note\b|dataset update|update\b|notice\b|\*\*)/i.test(paragraphs[0])) paragraphs.shift();
    t = paragraphs.join("\n\n");
  }
  const clean = t.replace(/\s+/g, " ").trim();
  return clean || null;
}

export function shorten(text: string | null | undefined, max: number): string | null {
  if (!text) return null;
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20))}...`;
}

export interface SavedMatch {
  city: string;
  sourceId: string;
  title: string;
  suggestedTitle: string | null;
  cityDescription: string | null;
  aiSummary: string | null;
  category: string | null;
  cataloged: boolean;
  sourceUrl: string;
  wordsMatched: number;
}

/**
 * Ranks saved datasets in the given sources by how many query words they contain, then by
 * where (title over AI text over the city's description, category and tags).
 */
export async function searchSaved(sources: string[], words: string[], limit: number): Promise<SavedMatch[]> {
  if (!words.length || !sources.length) return [];
  const q = await db();
  const params: unknown[] = [sources];
  const hit: string[] = [];
  const weight: string[] = [];
  for (const w of words) {
    params.push(`%${w}%`);
    const n = `$${params.length}`;
    const title = `d.title ilike ${n}`;
    const ai = `coalesce(e.fields::text, '') ilike ${n}`;
    const city = `(coalesce(d.meta->>'description', '') ilike ${n} or coalesce(d.meta->>'category', '') ilike ${n} or coalesce((d.meta->'tags')::text, '') ilike ${n})`;
    hit.push(`(case when ${title} or ${ai} or ${city} then 1 else 0 end)`);
    weight.push(`(case when ${title} then 3 else 0 end + case when ${ai} then 2 else 0 end + case when ${city} then 1 else 0 end)`);
  }
  params.push(limit);
  const rows = await q(
    `select * from (
       select d.city, d.source_id, d.title, d.meta, e.fields, (${hit.join(" + ")}) as matched, (${weight.join(" + ")}) as score
         from datasets d left join entries e on e.city = d.city and e.source_id = d.source_id
        where d.city = any($1::text[])
     ) m where matched > 0
     order by matched desc, score desc, (fields is not null) desc, title
     limit $${params.length}`,
    params,
  );
  return rows.map((r) => {
    const meta = (typeof r.meta === "string" ? JSON.parse(r.meta) : r.meta) as DatasetMeta;
    const fields = (typeof r.fields === "string" ? JSON.parse(r.fields) : r.fields) as { summary?: string; suggested_title?: string } | null;
    return {
      city: String(r.city),
      sourceId: String(r.source_id),
      title: String(r.title),
      suggestedTitle: fields?.suggested_title ?? null,
      cityDescription: shorten(cleanDescription(meta.description), 240),
      aiSummary: shorten(fields?.summary ?? null, 300),
      category: meta.category ?? null,
      cataloged: Boolean(fields),
      sourceUrl: meta.sourceUrl,
      wordsMatched: Number(r.matched),
    };
  });
}
