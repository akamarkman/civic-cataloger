import { adapterFor } from "./adapters";
import { db } from "./db";
import { PLACES, getPortal, sourceName, sourcesFor } from "./portals";
import { type Flag, type Profile, metadataFlags, profileDataset, titleKey } from "./quality";
import type { DatasetMeta, FetchedDataset } from "./types";

/** What the AI writes about a dataset. Every field here is "ai_inferred". */
export interface EntryFields {
  summary?: string;
  suggested_title?: string;
  column_definitions?: { field: string; definition: string; units?: string; confidence: "high" | "moderate" | "low" }[];
  subjects?: string[];
  temporal_coverage?: { start?: string; end?: string; note?: string };
  spatial_coverage?: string;
  quality_notes?: string[];
  confidence?: "high" | "moderate" | "low";
  evidence?: string;
}

export interface StoredEntry extends EntryFields {
  provenance: "ai_inferred";
  written_at: string;
  revisions: number;
}

export interface CatalogRecord {
  city: string;
  sourceId: string;
  fromCity: DatasetMeta;
  measured: { profile: Profile | null; flags: Flag[]; profiledAt: string | null };
  aiInferred: StoredEntry | null;
  links: { city: string; sourceId: string; title: string | null; joinKey: string; note: string | null }[];
  harvestedAt: string;
}

function asJson<T>(value: unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export async function saveDataset(fetched: FetchedDataset): Promise<void> {
  const q = await db();
  const m = fetched.meta;
  // A listing carries less than a full fetch, so never let it overwrite a complete record's columns.
  await q(
    `insert into datasets (city, source_id, platform, title, meta, raw, harvested_at)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, now())
     on conflict (city, source_id) do update set
       title = excluded.title,
       meta = case when (datasets.meta->>'complete')::boolean and not (excluded.meta->>'complete')::boolean
                   then excluded.meta || jsonb_build_object('columns', datasets.meta->'columns', 'complete', true, 'apiUrl', datasets.meta->'apiUrl', 'dataUpdatedAt', coalesce(excluded.meta->'dataUpdatedAt', datasets.meta->'dataUpdatedAt'))
                   else excluded.meta end,
       raw = case when (datasets.meta->>'complete')::boolean and not (excluded.meta->>'complete')::boolean
                  then datasets.raw else excluded.raw end,
       harvested_at = now()`,
    [m.city, m.sourceId, m.platform, m.title, JSON.stringify(m), JSON.stringify(fetched.raw ?? null)],
  );
}

/** Fetches the full record from the city and stores it. */
export async function refreshDataset(city: string, sourceId: string): Promise<DatasetMeta> {
  const portal = getPortal(city);
  const fetched = await adapterFor(portal.platform).get(portal, sourceId);
  await saveDataset(fetched);
  return fetched.meta;
}

export async function storedMeta(city: string, sourceId: string): Promise<DatasetMeta | null> {
  const q = await db();
  const rows = await q(`select meta from datasets where city = $1 and source_id = $2`, [city, sourceId]);
  return rows[0] ? asJson<DatasetMeta>(rows[0].meta) : null;
}

/** Stored record if it is complete, otherwise a fresh fetch. */
export async function completeMeta(city: string, sourceId: string): Promise<DatasetMeta> {
  const stored = await storedMeta(city, sourceId);
  if (stored?.complete) return stored;
  return refreshDataset(city, sourceId);
}

export async function rawRecord(city: string, sourceId: string): Promise<unknown> {
  const q = await db();
  const rows = await q(`select raw from datasets where city = $1 and source_id = $2`, [city, sourceId]);
  return rows[0] ? asJson(rows[0].raw) : null;
}

/**
 * Pulls the city's dataset listing into the catalog in pages, stopping before the time
 * budget runs out. Call again to continue; it resumes where it stopped.
 */
export async function harvest(city: string, budgetMs = 40000, restart = false) {
  const portal = getPortal(city);
  const adapter = adapterFor(portal.platform);
  const q = await db();
  const started = Date.now();
  const stateRows = await q(`select * from harvest_state where city = $1`, [city]);
  let state = stateRows[0] as { next_offset: number | null; harvested: number; done: boolean; total: number | null } | undefined;
  if (!state || restart || state.done) state = { next_offset: 0, harvested: 0, done: false, total: null };
  let offset: number | null = state.next_offset ?? 0;
  let harvested = state.harvested;
  let total = state.total;
  let pages = 0;
  while (offset !== null && Date.now() - started < budgetMs) {
    const page = await adapter.listPage(portal, offset, 100);
    for (const item of page.items) await saveDataset(item);
    harvested += page.items.length;
    total = page.total ?? total;
    offset = page.next;
    pages += 1;
    await q(
      `insert into harvest_state (city, next_offset, total, harvested, done, updated_at)
       values ($1, $2, $3, $4, $5, now())
       on conflict (city) do update set next_offset = $2, total = $3, harvested = $4, done = $5, updated_at = now()`,
      [city, offset, total, harvested, offset === null],
    );
  }
  return { city, pagesThisCall: pages, harvested, total, done: offset === null };
}

export async function saveProfile(city: string, sourceId: string, profile: Profile, flags: Flag[]) {
  const q = await db();
  await q(
    `insert into profiles (city, source_id, profile, flags, profiled_at) values ($1, $2, $3::jsonb, $4::jsonb, now())
     on conflict (city, source_id) do update set profile = excluded.profile, flags = excluded.flags, profiled_at = now()`,
    [city, sourceId, JSON.stringify(profile), JSON.stringify(flags)],
  );
}

export async function profile(city: string, sourceId: string) {
  const portal = getPortal(city);
  const meta = await refreshDataset(city, sourceId);
  const result = await profileDataset(adapterFor(portal.platform), portal, meta);
  const duplicates = await duplicatesOf(city, meta);
  for (const dup of duplicates) {
    result.flags.push({ kind: "duplicate_suspect", detail: `Near-identical title to "${dup.title}" (${dup.sourceId}).`, provenance: "measured" });
  }
  await saveProfile(city, sourceId, result.profile, result.flags);
  return { meta, ...result };
}

/**
 * Key for spotting the same dataset published twice. Junar portals deliberately publish a
 * file ("datasets-...") and a table built from it ("dataviews-...") under one title, so
 * only items of the same kind count as duplicates there.
 */
function duplicateKey(sourceId: string, title: string): string {
  const kind = /^(dataviews|datasets)-/.exec(sourceId)?.[1] ?? "";
  return `${kind}:${titleKey(title)}`;
}

async function duplicatesOf(city: string, meta: DatasetMeta) {
  const q = await db();
  const rows = await q(`select source_id, title from datasets where city = $1 and source_id <> $2`, [city, meta.sourceId]);
  const key = duplicateKey(meta.sourceId, meta.title);
  return rows
    .filter((r) => duplicateKey(String(r.source_id), String(r.title)) === key)
    .map((r) => ({ sourceId: String(r.source_id), title: String(r.title) }));
}

export async function writeEntry(city: string, sourceId: string, fields: EntryFields): Promise<StoredEntry> {
  const q = await db();
  const known = await storedMeta(city, sourceId);
  if (!known) await refreshDataset(city, sourceId);
  const existingRows = await q(`select fields from entries where city = $1 and source_id = $2`, [city, sourceId]);
  const existing = existingRows[0] ? asJson<StoredEntry>(existingRows[0].fields) : null;
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as EntryFields;
  const merged: StoredEntry = {
    ...(existing ?? {}),
    ...clean,
    provenance: "ai_inferred",
    written_at: new Date().toISOString(),
    revisions: (existing?.revisions ?? 0) + 1,
  };
  await q(
    `insert into entries (city, source_id, fields, updated_at) values ($1, $2, $3::jsonb, now())
     on conflict (city, source_id) do update set fields = excluded.fields, updated_at = now()`,
    [city, sourceId, JSON.stringify(merged)],
  );
  await q(`insert into entry_history (city, source_id, fields) values ($1, $2, $3::jsonb)`, [city, sourceId, JSON.stringify(clean)]);
  return merged;
}

export async function addLink(a: { city: string; sourceId: string }, b: { city: string; sourceId: string }, joinKey: string, note: string | null) {
  const q = await db();
  for (const side of [a, b]) {
    if (!(await storedMeta(side.city, side.sourceId))) await refreshDataset(side.city, side.sourceId);
  }
  await q(
    `insert into links (city_a, id_a, city_b, id_b, join_key, note) values ($1, $2, $3, $4, $5, $6)
     on conflict (city_a, id_a, city_b, id_b, join_key) do update set note = excluded.note`,
    [a.city, a.sourceId, b.city, b.sourceId, joinKey, note],
  );
}

export async function getRecord(city: string, sourceId: string): Promise<CatalogRecord | null> {
  const q = await db();
  const rows = await q(
    `select d.meta, d.harvested_at, p.profile, p.flags, p.profiled_at, e.fields
       from datasets d
       left join profiles p on p.city = d.city and p.source_id = d.source_id
       left join entries e on e.city = d.city and e.source_id = d.source_id
      where d.city = $1 and d.source_id = $2`,
    [city, sourceId],
  );
  const row = rows[0];
  if (!row) return null;
  const meta = asJson<DatasetMeta>(row.meta);
  const linkRows = await q(
    `select l.*, da.title as title_a, db.title as title_b from links l
       left join datasets da on da.city = l.city_a and da.source_id = l.id_a
       left join datasets db on db.city = l.city_b and db.source_id = l.id_b
      where (l.city_a = $1 and l.id_a = $2) or (l.city_b = $1 and l.id_b = $2)`,
    [city, sourceId],
  );
  const links = linkRows.map((l) => {
    const isA = l.city_a === city && l.id_a === sourceId;
    return {
      city: String(isA ? l.city_b : l.city_a),
      sourceId: String(isA ? l.id_b : l.id_a),
      title: (isA ? l.title_b : l.title_a) as string | null,
      joinKey: String(l.join_key),
      note: (l.note as string | null) ?? null,
    };
  });
  const flags = row.flags ? asJson<Flag[]>(row.flags) : metadataFlags(meta);
  return {
    city,
    sourceId,
    fromCity: meta,
    measured: { profile: row.profile ? asJson<Profile>(row.profile) : null, flags, profiledAt: row.profiled_at ? iso(row.profiled_at) : null },
    aiInferred: row.fields ? asJson<StoredEntry>(row.fields) : null,
    links,
    harvestedAt: iso(row.harvested_at),
  };
}

export interface CatalogListItem {
  city: string;
  sourceId: string;
  title: string;
  suggestedTitle: string | null;
  summary: string | null;
  cityDescription: string | null;
  cataloged: boolean;
  profiled: boolean;
  flags: Flag[];
  dataUpdatedAt: string | null;
  sourceUrl: string;
  category: string | null;
  tags: string[];
}

/** ArcGIS stores categories as paths ("/Categories/Health Services/Homeless"); keep the top level. */
export function cleanCategory(category: string | null | undefined): string | null {
  if (!category) return null;
  const parts = category.replace(/^\/?Categories\//i, "").split("/").map((p) => p.trim()).filter(Boolean);
  return parts[0] ?? null;
}

/** Every dataset in a city with its flags; listing-level flags are computed for unprofiled ones. */
export async function listCatalog(city: string): Promise<CatalogListItem[]> {
  getPortal(city);
  const q = await db();
  const rows = await q(
    `select d.source_id, d.meta, p.flags, e.fields
       from datasets d
       left join profiles p on p.city = d.city and p.source_id = d.source_id
       left join entries e on e.city = d.city and e.source_id = d.source_id
      where d.city = $1 order by d.title`,
    [city],
  );
  const items = rows.map((row) => {
    const meta = asJson<DatasetMeta>(row.meta);
    const entry = row.fields ? asJson<StoredEntry>(row.fields) : null;
    return {
      city,
      sourceId: String(row.source_id),
      title: meta.title,
      suggestedTitle: entry?.suggested_title ?? null,
      summary: entry?.summary ?? null,
      cityDescription: meta.description,
      cataloged: Boolean(entry),
      profiled: Boolean(row.flags),
      flags: row.flags ? asJson<Flag[]>(row.flags) : metadataFlags(meta),
      dataUpdatedAt: meta.dataUpdatedAt,
      sourceUrl: meta.sourceUrl,
      category: cleanCategory(meta.category),
      tags: meta.tags ?? [],
    };
  });
  // Duplicate titles are visible from the listing alone, so flag them for every dataset.
  const byKey = new Map<string, CatalogListItem[]>();
  for (const item of items) {
    const key = duplicateKey(item.sourceId, item.title);
    byKey.set(key, [...(byKey.get(key) ?? []), item]);
  }
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    for (const item of group) {
      if (item.flags.some((f) => f.kind === "duplicate_suspect")) continue;
      const others = group.filter((o) => o !== item).map((o) => `"${o.title}" (${o.sourceId})`);
      item.flags.push({ kind: "duplicate_suspect", detail: `Near-identical title to ${others.join(", ")}.`, provenance: "measured" });
    }
  }
  return items;
}

export async function status(city: string) {
  const items = await listCatalog(city);
  const q = await db();
  const harvestRows = await q(`select * from harvest_state where city = $1`, [city]);
  const linkRows = await q(`select count(*)::int as n from links where city_a = $1 or city_b = $1`, [city]);
  const flagCounts: Record<string, number> = {};
  for (const item of items) for (const f of item.flags) flagCounts[f.kind] = (flagCounts[f.kind] ?? 0) + 1;
  const h = harvestRows[0];
  return {
    city,
    datasets: items.length,
    harvest: h ? { harvested: Number(h.harvested), total: h.total === null ? null : Number(h.total), done: Boolean(h.done) } : null,
    cataloged: items.filter((i) => i.cataloged).length,
    profiled: items.filter((i) => i.profiled).length,
    // No description, or one that only repeats the title.
    missingDescription: items.filter((i) => i.flags.some((f) => f.kind === "undocumented")).length,
    flagged: items.filter((i) => i.flags.length).length,
    flagCounts,
    links: Number(linkRows[0]?.n ?? 0),
  };
}

/** Every dataset across the sources a city name covers (see sourcesFor). */
export async function listPlace(key: string): Promise<CatalogListItem[]> {
  const out: CatalogListItem[] = [];
  for (const p of sourcesFor(key)) out.push(...(await listCatalog(p.city)));
  return out;
}

/** Progress for a city name: one source's status, or the sum of a city's sources. */
export async function placeStatus(key: string) {
  const parts: (Awaited<ReturnType<typeof status>> & { source: string; label: string })[] = [];
  for (const p of sourcesFor(key)) parts.push({ source: sourceName(p.city), label: p.sourceLabel, ...(await status(p.city)) });
  if (parts.length === 1) return parts[0];
  const sum = (k: "datasets" | "cataloged" | "profiled" | "missingDescription" | "flagged" | "links") => parts.reduce((n, p) => n + p[k], 0);
  const flagCounts: Record<string, number> = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.flagCounts)) flagCounts[k] = (flagCounts[k] ?? 0) + v;
  return {
    city: key,
    datasets: sum("datasets"),
    cataloged: sum("cataloged"),
    profiled: sum("profiled"),
    missingDescription: sum("missingDescription"),
    flagged: sum("flagged"),
    flagCounts,
    links: sum("links"),
    sources: parts,
  };
}

/**
 * Which source holds a dataset, given a city name that may cover several. Looks for the id
 * in saved records first, then goes by the shape of the id (Junar ids start "dataviews-"
 * or "datasets-").
 */
export async function resolveSource(key: string, sourceId: string): Promise<string> {
  const sources = sourcesFor(key);
  if (sources.length === 1) return sources[0].city;
  const q = await db();
  const rows = await q(`select city from datasets where source_id = $1 and city = any($2::text[])`, [sourceId, sources.map((p) => p.city)]);
  if (rows[0]) return String(rows[0].city);
  const junarShape = /^(dataviews|datasets)-\d+$/.test(sourceId);
  const byShape = sources.find((p) => (p.platform === "junar") === junarShape);
  return (byShape ?? sources[0]).city;
}

/**
 * Dataset, cataloged and checked counts for every city in one query; cheap enough to show
 * all cities at once. placeStatus has the full picture for one city.
 */
export async function countsByPlace(): Promise<Record<string, { datasets: number; cataloged: number; profiled: number }>> {
  const q = await db();
  const rows = await q(
    `select d.city, count(*)::int as datasets, count(e.source_id)::int as cataloged, count(p.source_id)::int as profiled
       from datasets d
       left join entries e on e.city = d.city and e.source_id = d.source_id
       left join profiles p on p.city = d.city and p.source_id = d.source_id
      group by d.city`,
  );
  const bySource = new Map(rows.map((r) => [String(r.city), r]));
  const out: Record<string, { datasets: number; cataloged: number; profiled: number }> = {};
  for (const place of PLACES) {
    const sum = { datasets: 0, cataloged: 0, profiled: 0 };
    for (const s of place.sources) {
      const r = bySource.get(s.city);
      if (!r) continue;
      sum.datasets += Number(r.datasets);
      sum.cataloged += Number(r.cataloged);
      sum.profiled += Number(r.profiled);
    }
    out[place.key] = sum;
  }
  return out;
}
