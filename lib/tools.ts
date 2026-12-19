import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { adapterFor } from "./adapters";
import {
  addLink,
  completeMeta,
  getRecord,
  harvest,
  listPlace,
  countsByPlace,
  placeStatus,
  profile,
  rawRecord,
  refreshDataset,
  resolveSource,
  writeEntry,
} from "./catalog";
import { db } from "./db";
import { withTimeout } from "./http";
import { toDcat, toMarcCollection, toMarkdown } from "./export";
import { PLACES, PORTALS, getPortal, sourceName, sourcesFor } from "./portals";
import { cleanDescription, queryWords, relatedWords, searchSaved, shorten } from "./search";

const INTRO = `Civic Cataloger gives you one set of tools over the open-data portals of San Francisco Bay Area cities and counties, which run on different platforms (Socrata, CKAN, ArcGIS, Junar), plus a permanent catalog that AI sessions write as they work.

Places: cities (${PLACES.filter((p) => p.kind === "city").map((p) => p.key).join(", ")}); counties (${PLACES.filter((p) => p.kind === "county").map((p) => p.key).join(", ")}); and the region (bay-area: MTC/ABAG). Pass the place's key; a place with several sources (such as a city portal plus map layers) is searched across all of them. list_portals shows each place's sources and how much is saved.`;

const READ_STEPS = `How to work:
1. New to a city? Start with city_overview: what it publishes, by topic, how well documented it is, and example questions.
2. Find data with search_datasets. It searches the cities' portals live and every dataset already saved here, including AI-written summaries, and suggests related words when nothing matches.
3. Before relying on a dataset, read it with get_dataset. Every fact is labelled with where it came from: fromCity (what the city published), measured (computed from the data), aiInferred (written by an AI in an earlier session; helpful but unverified).
4. Pull rows with query_dataset. Filters use each platform's own syntax; the tool description explains it.`;

const ANSWER_RULES = `When answering a user, cite the dataset title and its source link, and say when a dataset is flagged stale, empty or incomplete.`;

/** The guidance an assistant gets on connecting, matched to what this connection can do. */
export function serverInstructions(canWrite: boolean): string {
  if (!canWrite) {
    return `${INTRO}\n\n${READ_STEPS}\n\n${ANSWER_RULES}\n\nThis connection is read-only: you can search and read everything, including what earlier sessions cataloged, but not change the catalog.`;
  }
  return `${INTRO}\n\n${READ_STEPS}
5. Catalog as you go. Whenever you learn something about a dataset that the city did not write down (what it contains, what a column means, what period it covers, how it connects to another dataset), save it with write_catalog_entry or link_datasets. Only state what you saw in the data or the city's metadata; name the evidence and give a confidence. The next session starts from what you save.
6. To catalog a whole city: harvest_portal until done, then list_catalog with filter "uncataloged" and work through datasets: profile_dataset, look at sample rows, write_catalog_entry. catalog_status shows progress.

${ANSWER_RULES}`;
}

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] };
}

function failure(error: unknown) {
  return { content: [{ type: "text" as const, text: `Error: ${(error as Error).message}` }], isError: true };
}

const city = z
  .string()
  .describe("City, county or region key, e.g. palo-alto, oakland, san-mateo-county, bay-area (list_portals has them all). A place with several sources covers all of them.");
const EXAMPLE_QUESTIONS: Record<string, string[]> = {
  "palo-alto": [
    "Where are road problem reports concentrated in Palo Alto?",
    "Which Palo Alto streets have the oldest pavement?",
    "What does Palo Alto publish about city salaries and the budget?",
  ],
  "san-francisco": [
    "How many street trees does San Francisco maintain, and which species are most common?",
    "What are the most common 311 service requests in San Francisco this month?",
    "What does San Francisco publish about pavement condition?",
  ],
  "san-jose": [
    "What does San Jose publish about pavement condition?",
    "Where are San Jose's parks and what amenities do they list?",
    "What does San Jose publish about its budget?",
  ],
};
const datasetId = z.string().describe("Dataset id as returned by search_datasets or list_catalog (sourceId).");

/** City overview: what a city publishes, by topic, how well it is documented, and where to start. */
async function cityOverview(key: string) {
  const sources = sourcesFor(key);
  const items = await listPlace(key);
  const progress = await placeStatus(key);
  const topics = new Map<string, number>();
  for (const i of items) {
    const portal = getPortal(i.city);
    const topic = i.category ?? (sources.length > 1 ? portal.sourceLabel : "Uncategorized");
    topics.set(topic, (topics.get(topic) ?? 0) + 1);
  }
  // Map-layer hubs rarely set categories; their keywords are the next best guide to topics.
  let topicSource = "the city's categories";
  const placeWords = (PLACES.find((p) => p.sources.some((x) => sources.includes(x)))?.name ?? "").toLowerCase().replace(/, ca$/, "");
  if (items.filter((i) => i.category).length < items.length / 2) {
    const tagCounts = new Map<string, { label: string; n: number }>();
    for (const i of items) {
      for (const t of new Set(i.tags.map((x) => x.trim()).filter((x) => x.length > 2 && x.length < 40))) {
        const k = t.toLowerCase();
        if (/^(gis|data|map|maps|layer|layers|city|county|open data|public|feature|service|view|test|poi|survey123|basemap|city basemap)$/.test(k) || /^\d+$/.test(k)) continue;
        // The place's own name and short codes for it ("CMV") say nothing about topic.
        if (placeWords.includes(k) || k.includes(placeWords) || /^[A-Z0-9]{2,5}$/.test(t)) continue;
        const cur = tagCounts.get(k) ?? { label: t, n: 0 };
        cur.n += 1;
        tagCounts.set(k, cur);
      }
    }
    const common = [...tagCounts.values()].filter((t) => t.n >= 2).sort((a, b) => b.n - a.n).slice(0, 15);
    if (common.length) {
      topics.clear();
      for (const t of common) topics.set(t.label, t.n);
      topicSource = "keywords on the datasets (the portal sets few categories); a dataset can have several";
    }
  }
  const place = PLACES.find((p) => p.sources.every((s) => sources.includes(s)) && p.sources.length === sources.length);
  const recent = items
    .filter((i) => i.dataUpdatedAt)
    .sort((a, b) => String(b.dataUpdatedAt).localeCompare(String(a.dataUpdatedAt)))
    .slice(0, 5);
  return {
    city: key,
    name: place?.name ?? sources[0].name,
    sources: sources.map((p) => ({
      source: sourceName(p.city),
      label: p.sourceLabel,
      platform: p.platform,
      homepage: p.homepage,
      notes: p.notes ?? null,
      datasets: items.filter((i) => i.city === p.city).length,
    })),
    progress: {
      datasets: progress.datasets,
      catalogedByAi: progress.cataloged,
      checkedForQuality: progress.profiled,
      missingDescription: progress.missingDescription,
      flagged: progress.flagged,
      flagCounts: progress.flagCounts,
    },
    topicsFrom: topicSource,
    topics: [...topics.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([topic, datasets]) => ({ topic, datasets })),
    alreadyCataloged: items
      .filter((i) => i.cataloged)
      .slice(0, 8)
      .map((i) => ({ city: i.city, sourceId: i.sourceId, title: i.suggestedTitle ?? i.title, summary: shorten(i.summary, 200) })),
    recentlyUpdated: recent.map((i) => ({ city: i.city, sourceId: i.sourceId, title: i.title, dataUpdatedAt: i.dataUpdatedAt })),
    exampleQuestions: place && EXAMPLE_QUESTIONS[place.key]
      ? EXAMPLE_QUESTIONS[place.key]
      : [...topics.entries()]
          .filter(([t]) => !/map layers|uncategorized|general|other/i.test(t))
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([t]) => `What does ${(place?.name ?? key).replace(/, CA$/, "")} publish about ${t.toLowerCase()}?`),
    note:
      items.length === 0
        ? "Nothing has been saved for this city yet, so topics are unknown. search_datasets still searches the city's portal live."
        : sources.some((p) => !items.some((i) => i.city === p.city))
          ? "Some sources have not been saved yet; search_datasets still searches them live."
          : null,
  };
}

const FLAG_MEANINGS = {
  stale: "Not updated for over twice its stated schedule, or over a year with no schedule.",
  empty: "The data has no rows.",
  broken: "The city's data address returned an error.",
  gappy: "At least one column is mostly empty.",
  undocumented: "No description, or one that only repeats the title.",
  placeholder_name: "The title looks like a test or placeholder name.",
  duplicate_suspect: "Another dataset in the same source has a near-identical title.",
};

const ZERO_HINT =
  "Nothing matched. The city may use other words for this: realValues lists the most common values of each field you filtered on. If one means what the question asks (e.g. pavement_defect for potholes), query again with it and say which label you counted.";

/**
 * The text fields a SoQL filter compares against quoted words, e.g. "service_subtype" in
 * "lower(service_subtype) like '%pothole%'" or "status = 'Open'". Date ranges (>, <, between)
 * are left out: only label-like comparisons are worth showing real values for.
 */
export function labelFields(filter: string | undefined): string[] {
  if (!filter) return [];
  const found = new Set<string>();
  const pattern = /(?:\b(?:lower|upper)\(\s*)?\b([A-Za-z_][\w]*)\s*\)?\s*(?:=|!=|<>|\bnot\s+like\b|\blike\b|\bnot\s+in\b|\bin\b)\s*\(?\s*'/gi;
  for (const m of filter.matchAll(pattern)) {
    const field = m[1];
    if (!/^(and|or|not|lower|upper)$/i.test(field)) found.add(field);
  }
  return [...found].slice(0, 3);
}

/** The most common real values of each label field a filter used, so a wrong guess at a label can be corrected. */
async function realLabels(
  adapter: ReturnType<typeof adapterFor>,
  portal: ReturnType<typeof getPortal>,
  meta: Awaited<ReturnType<typeof completeMeta>>,
  filter: string | undefined,
): Promise<Record<string, unknown[]> | null> {
  if (portal.platform !== "socrata") return null;
  const fields = labelFields(filter);
  if (!fields.length) return null;
  const out: Record<string, unknown[]> = {};
  await Promise.all(
    fields.map(async (field) => {
      try {
        // Grouping a whole dataset can be slow on a cold server: a hint is not worth a long wait.
        const { rows } = await withTimeout(adapter.rows(portal, meta, { limit: 40, offset: 0, groupBy: field }), 3000);
        out[field] = rows.map((r) => r[field]).filter((v) => v !== undefined && v !== null);
      } catch {
        // A field that cannot be grouped is left out; the zero still stands.
      }
    }),
  );
  return Object.keys(out).length ? out : null;
}

/**
 * `liveSearchMs` caps how long search_datasets waits for the cities' own search pages; the
 * saved catalog is searched either way. The text-line brain passes a short cap so one slow
 * portal cannot use up an answer's time; assistants connected over MCP keep the long one.
 */
const STATS_ROWS = 1000;

/** A number from a city's cell: "91", "1,204", " 3.5 " all count; blanks and words do not. */
export function cellNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Count, average, min, max and sum of a numeric field over rows, rounded to 2 decimals. */
export function summarize(values: unknown[]): { count: number; average: number | null; min: number | null; max: number | null; sum: number | null; skipped: number } {
  const nums = values.map(cellNumber).filter((n): n is number => n !== null);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  if (!nums.length) return { count: 0, average: null, min: null, max: null, sum: null, skipped: values.length };
  const sum = nums.reduce((a, b) => a + b, 0);
  return { count: nums.length, average: r2(sum / nums.length), min: Math.min(...nums), max: Math.max(...nums), sum: r2(sum), skipped: values.length - nums.length };
}

/** Field statistics, worked out by the city's server where it can (Socrata) and here otherwise. */
async function fieldStats(
  adapter: ReturnType<typeof adapterFor>,
  portal: ReturnType<typeof getPortal>,
  meta: Awaited<ReturnType<typeof completeMeta>>,
  field: string,
  filter: string | undefined,
  layer: number | undefined,
) {
  if (portal.platform === "socrata") {
    const result = await adapter.rows(portal, meta, {
      limit: 1,
      filter,
      fields: [`count(${field}) as count`, `avg(${field}) as average`, `min(${field}) as min`, `max(${field}) as max`, `sum(${field}) as sum`],
    });
    const row = result.rows[0] ?? {};
    const num = (k: string) => cellNumber(row[k]);
    const avg = num("average");
    return { count: num("count") ?? 0, average: avg === null ? null : Math.round(avg * 100) / 100, min: num("min"), max: num("max"), sum: num("sum"), requestUrl: result.requestUrl, rowsRead: "all (worked out by the city's server)" };
  }
  const result = await adapter.rows(portal, meta, { limit: STATS_ROWS, offset: 0, filter, layer });
  const key = Object.keys(result.rows[0] ?? {}).find((k) => k.toLowerCase() === field.toLowerCase()) ?? field;
  const stats = summarize(result.rows.map((r) => (r as Record<string, unknown>)[key]));
  return {
    ...stats,
    requestUrl: result.requestUrl,
    rowsRead: result.rows.length,
    ...(result.rows.length >= STATS_ROWS ? { warning: `Only the first ${STATS_ROWS} matching rows were read; narrow the filter for an exact figure.` } : {}),
    ...(result.rows.length && !(key in (result.rows[0] as object)) ? { warning: `No field named ${field}; fields are: ${Object.keys(result.rows[0] as object).join(", ")}` } : {}),
  };
}

export function registerTools(server: McpServer, options: { canWrite: boolean; liveSearchMs?: number }) {
  const liveSearchMs = options.liveSearchMs ?? 12000;
  server.registerTool(
    "list_portals",
    {
      title: "List cities",
      description: "The cities this server covers, the portals each publishes through, and how far cataloging has got.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const counts = await countsByPlace();
        const cities = PLACES.map((place) => ({
          city: place.key,
          name: place.name,
          kind: place.kind,
          sources: place.sources.map((p) => ({ source: sourceName(p.city), label: p.sourceLabel, platform: p.platform, homepage: p.homepage })),
          saved: counts[place.key],
        }));
        return text({ canWriteCatalog: options.canWrite, cities, note: "city_overview gives one place's topics, quality and example questions." });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "city_overview",
    {
      title: "City overview",
      description:
        "Start here for a city: what it publishes and through which portals, datasets per topic, how many are documented or flagged, what is already cataloged, recently updated datasets, and example questions to ask.",
      inputSchema: z.object({ city }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c }) => {
      try {
        return text(await cityOverview(c));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "search_datasets",
    {
      title: "Search datasets",
      description:
        "Search one or all cities for datasets. Returns live matches from each city's portal plus matches among every dataset saved here (titles, the city's descriptions, categories, tags and AI-written summaries), ranked by how many of your words they contain. When nothing matches, it retries with related words and says which.",
      inputSchema: z.object({
        query: z.string().describe("Plain words, e.g. 'pavement condition' or 'street trees'."),
        city: city.optional().describe("Limit to one city; omit to search all."),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, city: only, limit }) => {
      try {
        const portals = only ? sourcesFor(only) : PORTALS;
        const sources = portals.map((p) => p.city);
        // Across every place, take a few live results from each portal and give slow ones liveSearchMs.
        const perPortal = only ? limit : Math.min(limit, 3);
        const live = await Promise.allSettled(portals.map((p) => withTimeout(adapterFor(p.platform).search(p, query, perPortal), liveSearchMs)));
        const errors = live.flatMap((r, i) => (r.status === "rejected" ? [{ city: portals[i].city, error: (r.reason as Error).message }] : []));
        const liveMatches = live.flatMap((r) =>
          r.status === "fulfilled"
            ? r.value.map(({ meta }) => ({
                city: meta.city,
                sourceId: meta.sourceId,
                title: meta.title,
                description: shorten(cleanDescription(meta.description), 240),
                dataUpdatedAt: meta.dataUpdatedAt,
                sourceUrl: meta.sourceUrl,
              }))
            : [],
        );
        let saved = await searchSaved(sources, queryWords(query), only ? limit : Math.max(limit, 15));
        let relatedTried: string[] = [];
        if (!liveMatches.length && !saved.length) {
          relatedTried = relatedWords(query);
          saved = await searchSaved(sources, relatedTried, limit);
        }
        // A live match already shown is enriched with anything saved about it rather than listed twice.
        const savedByKey = new Map(saved.map((m) => [`${m.city}/${m.sourceId}`, m]));
        const enrichedLive = liveMatches.map((m) => {
          const s = savedByKey.get(`${m.city}/${m.sourceId}`);
          return s?.cataloged ? { ...m, suggestedTitle: s.suggestedTitle, aiSummary: s.aiSummary } : m;
        });
        const liveKeys = new Set(liveMatches.map((m) => `${m.city}/${m.sourceId}`));
        const catalogMatches = saved
          .filter((m) => !liveKeys.has(`${m.city}/${m.sourceId}`) || m.cataloged)
          .map(({ wordsMatched: _w, ...m }) => m);

        const hints: string[] = [];
        if (relatedTried.length) {
          hints.push(
            catalogMatches.length
              ? `Nothing used your words, so these matches use related words: ${relatedTried.join(", ")}.`
              : `Nothing matched your words or related ones (${relatedTried.join(", ") || "none known"}).`,
          );
        }
        if (!enrichedLive.length && !catalogMatches.length) {
          if (only) {
            const elsewhere = PORTALS.filter((p) => !sources.includes(p.city)).map((p) => p.city);
            const other = await searchSaved(elsewhere, [...queryWords(query), ...relatedWords(query)], 5);
            if (other.length) {
              const cities = [...new Set(other.map((m) => getPortal(m.city).name))];
              hints.push(`Other cities have matches (${cities.join(", ")}); search again without a city to see them.`);
            }
          }
          hints.push("City portals match exact words; try the word the city would use (e.g. 'pavement' rather than 'potholes'), or call city_overview to see this city's topics.");
        }
        if (errors.length) hints.push("Some portals did not answer; their saved datasets are still searched.");
        return text({ liveMatches: enrichedLive, catalogMatches, errors, ...(hints.length ? { hints } : {}) });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "get_dataset",
    {
      title: "Get dataset",
      description:
        "Full record for one dataset: what the city published (fromCity), what was measured from the data (measured: row count, date range, empty columns, quality flags), what AI sessions have written (aiInferred), and connected datasets.",
      inputSchema: z.object({
        city,
        id: datasetId,
        refresh: z.boolean().default(false).describe("Re-fetch the city's metadata even if it is saved."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, id, refresh }) => {
      try {
        const source = await resolveSource(c, id);
        if (refresh) await refreshDataset(source, id);
        else await completeMeta(source, id);
        const record = await getRecord(source, id);
        if (!record) return text("Not found.");
        return text({ ...record, flagMeanings: Object.fromEntries(record.measured.flags.map((f) => [f.kind, FLAG_MEANINGS[f.kind as keyof typeof FLAG_MEANINGS] ?? null])) });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "get_raw_record",
    {
      title: "Get raw platform record",
      description: "The untouched metadata response from the city's platform for one dataset, as last fetched.",
      inputSchema: z.object({ city, id: datasetId }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, id }) => {
      try {
        return text((await rawRecord(await resolveSource(c, id), id)) ?? "Not fetched yet; call get_dataset first.");
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "query_dataset",
    {
      title: "Query dataset rows",
      description: `Fetch rows from a dataset. Filter syntax depends on the platform the dataset lives on (get_dataset shows it as fromCity.platform):
- Socrata (san-francisco): SoQL where clause, e.g. "status = 'Open' AND requested_datetime > '2026-01-01'"
- ArcGIS (palo-alto map layers): SQL where clause, e.g. "STREET = 'Middlefield Road'"
- Junar (palo-alto city portal, ids like dataviews-123): "columnN[contains]text", N counting columns from 0, e.g. "column1[contains]MIDDLEFIELD". Use one distinctive word: the portal matches each word separately, so "EL CAMINO" also matches "ABEL" and "CARMEL". Values may contain double spaces ("MIDDLEFIELD  ROAD").
- CKAN (san-jose): full-text search words (no field conditions)
Use get_dataset first to learn field names. Returns the exact request URL so answers can cite it.`,
      inputSchema: z.object({
        city,
        id: datasetId,
        filter: z.string().optional(),
        fields: z.array(z.string()).optional().describe("Field names to return; omit for all."),
        order: z.string().optional().describe("Socrata/ArcGIS order clause, e.g. 'TS DESC'."),
        limit: z.number().int().min(1).max(1000).default(50),
        offset: z.number().int().min(0).default(0).describe("Rows to skip, for reading past the first 1000: offset 1000 with limit 1000 gives rows 1001-2000."),
        layer: z.number().int().optional().describe("ArcGIS only: layer number when a service has several."),
        count_only: z.boolean().default(false).describe("Return only the number of matching rows."),
        stats_field: z
          .string()
          .optional()
          .describe("For an average, total, minimum or maximum: the numeric field to summarize over the matching rows. Returns count, average, min, max and sum worked out by the server, so you never add up rows yourself."),
        group_by: z
          .string()
          .optional()
          .describe("Socrata only (san-francisco, oakland, berkeley, richmond, the Socrata county portals, bay-area): count rows per value of this field, e.g. 'service_name'. Returns one row per value with n, largest first; combine with filter for a time window."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, id, filter, fields, order, limit, offset, layer, count_only, group_by, stats_field }) => {
      let fieldNames: string[] = [];
      try {
        const source = await resolveSource(c, id);
        const portal = getPortal(source);
        const meta = await completeMeta(source, id);
        fieldNames = meta.columns.map((col) => col.field);
        const adapter = adapterFor(portal.platform);
        if (stats_field) {
          const stats = await fieldStats(adapter, portal, meta, stats_field, filter, layer);
          return text({ title: meta.title, sourceUrl: meta.sourceUrl, dataUpdatedAt: meta.dataUpdatedAt ?? null, filter: filter ?? null, field: stats_field, ...stats });
        }
        if (count_only) {
          const count = await adapter.count(portal, meta, filter);
          const labels = count === 0 ? await realLabels(adapter, portal, meta, filter) : null;
          return text({
            title: meta.title,
            sourceUrl: meta.sourceUrl,
            dataUpdatedAt: meta.dataUpdatedAt ?? null,
            filter: filter ?? null,
            count,
            ...(labels ? { noMatchHint: ZERO_HINT, realValues: labels } : {}),
          });
        }
        if (group_by && portal.platform !== "socrata") {
          return failure(new Error(`group_by works on Socrata portals only; this dataset is on ${portal.platform}. Use count_only with a filter per value instead.`));
        }
        const result = await adapter.rows(portal, meta, { limit, offset, filter, fields, order, layer, groupBy: group_by });
        const labels = result.rows.length === 0 && !offset ? await realLabels(adapter, portal, meta, filter) : null;
        return text({
          ...(labels ? { noMatchHint: ZERO_HINT, realValues: labels } : {}),
          title: meta.title,
          sourceUrl: meta.sourceUrl,
          dataUpdatedAt: meta.dataUpdatedAt ?? null,
          requestUrl: result.requestUrl,
          offset,
          rowCount: result.rows.length,
          rows: result.rows,
        });
      } catch (e) {
        // A wrong field name is the usual cause; giving the real ones saves a get_dataset call.
        if (fieldNames.length) {
          return failure(new Error(`${(e as Error).message}\nThis dataset's fields: ${fieldNames.slice(0, 60).join(", ")}`));
        }
        return failure(e);
      }
    },
  );

  server.registerTool(
    "catalog_status",
    {
      title: "Catalog status",
      description: "How far cataloging has got: datasets known, cataloged, checked for quality, flagged by kind, links. Omit city for every city.",
      inputSchema: z.object({ city: city.optional() }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c }) => {
      try {
        if (c) return text({ ...(await placeStatus(c)), flagMeanings: FLAG_MEANINGS });
        const counts = await countsByPlace();
        return text({
          places: PLACES.map((p) => ({ city: p.key, name: p.name, ...counts[p.key] })),
          note: "Pass a city for its flags and quality detail.",
        });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "list_catalog",
    {
      title: "List catalog",
      description:
        "Datasets saved for a city, with quality flags and any AI summary; cataloged ones first. Filter by state or by topic (city_overview lists a city's topics).",
      inputSchema: z.object({
        city,
        filter: z.enum(["all", "uncataloged", "cataloged", "flagged", "undocumented"]).default("all"),
        topic: z.string().optional().describe("Only datasets whose city category contains this text, e.g. 'Infrastructure'."),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, filter, topic, limit, offset }) => {
      try {
        const all = await listPlace(c);
        const chosen = all
          .filter((i) =>
            filter === "uncataloged" ? !i.cataloged
            : filter === "cataloged" ? i.cataloged
            : filter === "flagged" ? i.flags.length > 0
            : filter === "undocumented" ? i.flags.some((f) => f.kind === "undocumented")
            : true,
          )
          .filter((i) => !topic || (i.category ?? getPortal(i.city).sourceLabel).toLowerCase().includes(topic.toLowerCase()))
          .sort((a, b) => Number(b.cataloged) - Number(a.cataloged));
        return text({
          total: chosen.length,
          offset,
          items: chosen.slice(offset, offset + limit).map((i) => ({
            city: i.city,
            sourceId: i.sourceId,
            title: i.title,
            suggestedTitle: i.suggestedTitle,
            topic: i.category,
            summary: shorten(i.summary, 200),
            cityDescription: shorten(cleanDescription(i.cityDescription), 160),
            flags: i.flags.map((f) => f.kind),
          })),
          ...(chosen.length === 0 && topic ? { hint: "No datasets in that topic; city_overview lists the topics this city uses." } : {}),
        });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "export_catalog",
    {
      title: "Export catalog",
      description:
        "Export saved catalog records: 'markdown' (wiki pages), 'dcat' (DCAT-US JSON, the open-data standard), or 'marc21' (MARCXML library records). Omit ids for every cataloged dataset in the city.",
      inputSchema: z.object({
        city,
        format: z.enum(["markdown", "dcat", "marc21"]),
        ids: z.array(z.string()).optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, format, ids }) => {
      try {
        const chosen = ids
          ? await Promise.all(ids.map(async (id) => ({ city: await resolveSource(c, id), sourceId: id })))
          : (await listPlace(c)).filter((i) => i.cataloged).map((i) => ({ city: i.city, sourceId: i.sourceId }));
        const records = [];
        for (const item of chosen.slice(0, 100)) {
          const r = await getRecord(item.city, item.sourceId);
          if (r) records.push(r);
        }
        if (!records.length) {
          return text(
            options.canWrite
              ? "Nothing cataloged yet for that selection. Catalog datasets first: list_catalog with filter 'uncataloged', then profile_dataset and write_catalog_entry for each."
              : "Nothing cataloged yet for that selection. This connection is read-only, so it cannot add entries; get_dataset still shows what the city published for any dataset.",
          );
        }
        if (format === "markdown") return text(records.map(toMarkdown).join("\n\n---\n\n"));
        if (format === "dcat") return text(toDcat(records));
        return text(toMarcCollection(records));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerResource(
    "catalog-entry",
    new ResourceTemplate("catalog://{city}/{id}", {
      list: async () => {
        const q = await db();
        const rows = await q(`select d.city, d.source_id, d.title from entries e join datasets d on d.city = e.city and d.source_id = e.source_id order by e.updated_at desc limit 200`);
        return { resources: rows.map((r) => ({ uri: `catalog://${r.city}/${r.source_id}`, name: String(r.title), mimeType: "text/markdown" })) };
      },
    }),
    { title: "Catalog entry", description: "A dataset's catalog page as markdown.", mimeType: "text/markdown" },
    async (uri, variables) => {
      const record = await getRecord(String(variables.city), String(variables.id));
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: record ? toMarkdown(record) : "Not in the catalog." }] };
    },
  );

  registerPrompts(server, options);

  if (!options.canWrite) return;

  server.registerTool(
    "harvest_portal",
    {
      title: "Harvest portal",
      description:
        "Pull a city's full dataset listing into the catalog. Works in batches that fit one request; call again until done is true. restart starts over. A city with several sources is harvested one source at a time.",
      inputSchema: z.object({ city, restart: z.boolean().default(false) }),
    },
    async ({ city: c, restart }) => {
      try {
        const results = [];
        for (const p of sourcesFor(c)) {
          const r = await harvest(p.city, 40000, restart);
          results.push(r);
          if (!r.done) break;
        }
        const sources = sourcesFor(c);
        const done = results.length === sources.length && results.every((r) => r.done);
        return text(results.length === 1 && sources.length === 1 ? results[0] : { city: c, done, sources: results });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "profile_dataset",
    {
      title: "Profile dataset",
      description:
        "Measure a dataset: row count, empty columns, date range, staleness, duplicates. Saves the result as measured facts and returns it with example values per column, which help when writing column definitions.",
      inputSchema: z.object({ city, id: datasetId }),
    },
    async ({ city: c, id }) => {
      try {
        const result = await profile(await resolveSource(c, id), id);
        return text({ title: result.meta.title, columns: result.meta.columns, profile: result.profile, flags: result.flags });
      } catch (e) {
        return failure(e);
      }
    },
  );

  const confidence = z.enum(["high", "moderate", "low"]);
  server.registerTool(
    "write_catalog_entry",
    {
      title: "Write catalog entry",
      description:
        "Save what you learned about a dataset into the permanent catalog. Fields you pass replace earlier values; fields you omit are kept. Everything here is stored as AI-inferred, separately from what the city published. Describe only what the data or metadata shows, and say what you looked at in evidence.",
      inputSchema: z.object({
        city,
        id: datasetId,
        summary: z.string().optional().describe("Two to four plain sentences: what this is, who would use it, what one row is."),
        suggested_title: z.string().optional().describe("A clear human title, when the city's title is cryptic."),
        column_definitions: z
          .array(z.object({ field: z.string(), definition: z.string(), units: z.string().optional(), confidence }))
          .optional(),
        subjects: z.array(z.string()).optional().describe("Subject headings, Library of Congress style where possible, e.g. 'Pavements--California--Palo Alto'."),
        temporal_coverage: z.object({ start: z.string().optional(), end: z.string().optional(), note: z.string().optional() }).optional(),
        spatial_coverage: z.string().optional(),
        quality_notes: z.array(z.string()).optional(),
        confidence: confidence.optional(),
        evidence: z.string().optional().describe("What you based this on, e.g. 'field aliases and 50 sample rows'."),
      }),
    },
    async ({ city: c, id, ...fields }) => {
      try {
        return text({ saved: await writeEntry(await resolveSource(c, id), id, fields) });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "link_datasets",
    {
      title: "Link datasets",
      description: "Record that two datasets (same or different cities) can be joined or compared, and on what.",
      inputSchema: z.object({
        city_a: city,
        id_a: datasetId,
        city_b: city,
        id_b: datasetId,
        join_key: z.string().describe("What connects them, e.g. 'STREET name', 'parcel APN', 'location (both have coordinates)'."),
        note: z.string().optional(),
      }),
    },
    async ({ city_a, id_a, city_b, id_b, join_key, note }) => {
      try {
        await addLink({ city: await resolveSource(city_a, id_a), sourceId: id_a }, { city: await resolveSource(city_b, id_b), sourceId: id_b }, join_key, note ?? null);
        return text({ linked: true });
      } catch (e) {
        return failure(e);
      }
    },
  );
}

function userPrompt(body: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text: body } }] };
}

const cityArg = z.string().optional().describe("City, county or region, e.g. palo-alto, oakland, san-mateo-county. Leave empty for the whole Bay Area.");

/** Ready-made starting points; assistants such as Claude list these for the user to pick. */
function registerPrompts(server: McpServer, options: { canWrite: boolean }) {
  server.registerPrompt(
    "start_here",
    {
      title: "What can I ask about this city?",
      description: "A tour of a city's open data: what it publishes, what is well documented, and questions worth asking.",
      argsSchema: z.object({ city: cityArg }),
    },
    ({ city: c }) =>
      userPrompt(
        `I'm new to Civic Cataloger. ${c ? `Call city_overview for "${c}".` : "Call list_portals to see the Bay Area places covered, then city_overview for the three with the most saved datasets."} Then tell me in plain language: what kinds of data the city publishes and through which portals, which parts are well documented and which are missing descriptions or flagged, and five specific questions I could ask that the data can actually answer. Keep it short and link each portal.`,
      ),
  );

  server.registerPrompt(
    "answer_with_sources",
    {
      title: "Answer a question from city data, with sources",
      description: "Answers a question from the cities' open data, checking quality flags and citing every dataset and request used.",
      argsSchema: z.object({ question: z.string().describe("What you want to know."), city: cityArg }),
    },
    ({ question, city: c }) =>
      userPrompt(
        `Answer this from city open data using Civic Cataloger${c ? ` (city: ${c})` : ""}: ${question}

Work this way: search_datasets to find candidates (try the city's likely wording if the first search finds nothing); get_dataset on the ones you use, to learn the fields and check quality flags; query_dataset for the actual rows or counts. In the answer, cite each dataset's title and source link and the request URL you used, and say plainly if a dataset is stale, empty or incomplete.${options.canWrite ? " Save anything you learn that the city did not document with write_catalog_entry." : ""}`,
      ),
  );

  server.registerPrompt(
    "explore_topic",
    {
      title: "Find everything on a topic",
      description: "Lists the datasets on one topic across cities, what each contains, and how they connect.",
      argsSchema: z.object({ topic: z.string().describe("e.g. 'street trees', 'pavement', '311 requests'."), city: cityArg }),
    },
    ({ topic, city: c }) =>
      userPrompt(
        `Using Civic Cataloger, find every dataset about "${topic}"${c ? ` in ${c}` : " across all cities"}. For each: what one row is, the period it covers, how current it is, and any quality flags (use get_dataset). Then say which ones could be combined and on what field. Cite source links.`,
      ),
  );

  if (!options.canWrite) return;

  server.registerPrompt(
    "catalog_datasets",
    {
      title: "Catalog a batch of datasets",
      description: "Works through uncataloged datasets in a city, writing a summary, column definitions and subjects for each.",
      argsSchema: z.object({ city: z.string().describe("City, county or region key, e.g. palo-alto, oakland, san-mateo-county."), count: z.string().optional().describe("How many datasets; default 10.") }),
    },
    ({ city: c, count }) =>
      userPrompt(
        `Catalog ${count || "10"} datasets in ${c} with Civic Cataloger. Call catalog_status first; if nothing is harvested, call harvest_portal until done. Then list_catalog with filter "uncataloged", preferring flagged or undocumented ones. For each: profile_dataset, query_dataset for a few sample rows, then write_catalog_entry with a plain summary, a suggested title if the city's is cryptic, column definitions, Library of Congress style subjects, temporal coverage and quality notes, each with confidence and evidence. Link related datasets with link_datasets. Finish with catalog_status and a short report of what you found.`,
      ),
  );
}
