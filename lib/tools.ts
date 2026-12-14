import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
import { adapterFor } from "./adapters";
import {
  addLink,
  completeMeta,
  getRecord,
  harvest,
  listCatalog,
  profile,
  rawRecord,
  refreshDataset,
  status,
  writeEntry,
} from "./catalog";
import { db } from "./db";
import { toDcat, toMarcCollection, toMarkdown } from "./export";
import { PORTALS, getPortal } from "./portals";

export const SERVER_INSTRUCTIONS = `Civic Cataloger gives you one set of tools over city open-data portals that run on different platforms (Socrata, CKAN, ArcGIS, Junar), plus a permanent catalog that you help write.

How to work:
1. Find data with search_datasets. It searches the cities live and the saved catalog, where earlier sessions may already have described a dataset the city left undocumented.
2. Before relying on a dataset, read it with get_dataset. Every fact is labelled with where it came from: fromCity (what the city published), measured (computed from the data), aiInferred (written by an AI in an earlier session; treat as helpful but unverified).
3. Pull rows with query_dataset. Filters use each platform's own syntax; the tool description explains it.
4. Catalog as you go. Whenever you learn something about a dataset that the city did not write down (what it contains, what a column means, what period it covers, how it connects to another dataset), save it with write_catalog_entry or link_datasets, if those tools are available. Only state what you saw in the data or the city's metadata; name the evidence and give a confidence. The next session starts from what you save.
5. To catalog a whole city: harvest_portal until done, then list_catalog with filter "uncataloged" and work through datasets: profile_dataset, look at sample rows, write_catalog_entry. catalog_status shows progress.

When answering a user, cite the dataset title and its source link.`;

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] };
}

function failure(error: unknown) {
  return { content: [{ type: "text" as const, text: `Error: ${(error as Error).message}` }], isError: true };
}

const city = z.string().describe(`City slug. One of: ${PORTALS.map((p) => p.city).join(", ")}`);
const datasetId = z.string().describe("Dataset id as returned by search_datasets or list_catalog (sourceId).");

export function registerTools(server: McpServer, options: { canWrite: boolean }) {
  server.registerTool(
    "list_portals",
    {
      title: "List city portals",
      description: "The cities this server covers, their platform, and their catalog progress.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const out = [];
        for (const p of PORTALS) out.push({ ...p, catalog: await status(p.city) });
        return text({ canWriteCatalog: options.canWrite, portals: out });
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
        "Search one or all cities for datasets. Returns live matches from each city's portal and matches from the saved catalog, including AI-written summaries that make undocumented datasets findable.",
      inputSchema: z.object({
        query: z.string().describe("Plain words, e.g. 'pavement condition' or 'street trees'."),
        city: city.optional().describe("Limit to one city; omit to search all."),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ query, city: only, limit }) => {
      const portals = only ? [getPortal(only)] : PORTALS;
      const live = await Promise.allSettled(portals.map((p) => adapterFor(p.platform).search(p, query, limit)));
      const errors = live.flatMap((r, i) => (r.status === "rejected" ? [{ city: portals[i].city, error: (r.reason as Error).message }] : []));
      const liveMatches = live.flatMap((r) =>
        r.status === "fulfilled"
          ? r.value.map(({ meta }) => ({
              city: meta.city,
              sourceId: meta.sourceId,
              title: meta.title,
              description: meta.description?.slice(0, 240) ?? null,
              dataUpdatedAt: meta.dataUpdatedAt,
              sourceUrl: meta.sourceUrl,
            }))
          : [],
      );
      const q = await db();
      const words = query.split(/\s+/).filter((w) => w.length > 2);
      const catalogMatches = words.length
        ? await q(
            `select d.city, d.source_id, d.title, e.fields->>'suggested_title' as suggested_title, e.fields->>'summary' as summary
               from entries e join datasets d on d.city = e.city and d.source_id = e.source_id
              where ($1::text is null or d.city = $1)
                and (${words.map((_, i) => `(e.fields::text ilike $${i + 2} or d.title ilike $${i + 2})`).join(" or ")})
              limit $${words.length + 2}`,
            [only ?? null, ...words.map((w) => `%${w}%`), limit],
          )
        : [];
      return text({
        liveMatches,
        errors,
        catalogMatches: catalogMatches.map((r) => ({
          city: r.city,
          sourceId: r.source_id,
          title: r.title,
          suggestedTitle: r.suggested_title,
          summary: String(r.summary ?? "").slice(0, 300),
          provenance: "ai_inferred",
        })),
      });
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
        if (refresh) await refreshDataset(c, id);
        else await completeMeta(c, id);
        return text(await getRecord(c, id));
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
        return text((await rawRecord(c, id)) ?? "Not fetched yet; call get_dataset first.");
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "query_dataset",
    {
      title: "Query dataset rows",
      description: `Fetch rows from a dataset. Filter syntax depends on the city's platform:
- Socrata (san-francisco): SoQL where clause, e.g. "status = 'Open' AND requested_datetime > '2026-01-01'"
- ArcGIS (palo-alto-gis): SQL where clause, e.g. "STREET = 'Middlefield Road'"
- Junar (palo-alto): "columnN[contains]text", N counting columns from 0, e.g. "column1[contains]EMERSON"
- CKAN (san-jose): full-text search words (no field conditions)
Use get_dataset first to learn field names. Returns the exact request URL so answers can cite it.`,
      inputSchema: z.object({
        city,
        id: datasetId,
        filter: z.string().optional(),
        fields: z.array(z.string()).optional().describe("Field names to return; omit for all."),
        order: z.string().optional().describe("Socrata/ArcGIS order clause, e.g. 'TS DESC'."),
        limit: z.number().int().min(1).max(1000).default(50),
        layer: z.number().int().optional().describe("ArcGIS only: layer number when a service has several."),
        count_only: z.boolean().default(false).describe("Return only the number of matching rows."),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, id, filter, fields, order, limit, layer, count_only }) => {
      try {
        const portal = getPortal(c);
        const meta = await completeMeta(c, id);
        const adapter = adapterFor(portal.platform);
        if (count_only) return text({ count: await adapter.count(portal, meta, filter) });
        const result = await adapter.rows(portal, meta, { limit, filter, fields, order, layer });
        return text({ title: meta.title, sourceUrl: meta.sourceUrl, requestUrl: result.requestUrl, rowCount: result.rows.length, rows: result.rows });
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "catalog_status",
    {
      title: "Catalog status",
      description: "How far cataloging has got for a city: datasets known, cataloged, profiled, flagged by kind, links.",
      inputSchema: z.object({ city }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c }) => {
      try {
        return text(await status(c));
      } catch (e) {
        return failure(e);
      }
    },
  );

  server.registerTool(
    "list_catalog",
    {
      title: "List catalog",
      description: "Datasets saved for a city, with quality flags and any AI summary. Use filter 'uncataloged' to find work still to do.",
      inputSchema: z.object({
        city,
        filter: z.enum(["all", "uncataloged", "cataloged", "flagged", "undocumented"]).default("all"),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).default(0),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ city: c, filter, limit, offset }) => {
      try {
        const all = await listCatalog(c);
        const chosen = all.filter((i) =>
          filter === "uncataloged" ? !i.cataloged
          : filter === "cataloged" ? i.cataloged
          : filter === "flagged" ? i.flags.length > 0
          : filter === "undocumented" ? !i.cityDescription
          : true,
        );
        return text({
          total: chosen.length,
          offset,
          items: chosen.slice(offset, offset + limit).map((i) => ({
            sourceId: i.sourceId,
            title: i.title,
            suggestedTitle: i.suggestedTitle,
            summary: i.summary?.slice(0, 200) ?? null,
            cityDescription: i.cityDescription?.slice(0, 160) ?? null,
            flags: i.flags.map((f) => f.kind),
          })),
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
        const chosen = ids ?? (await listCatalog(c)).filter((i) => i.cataloged).map((i) => i.sourceId);
        const records = [];
        for (const id of chosen.slice(0, 100)) {
          const r = await getRecord(c, id);
          if (r) records.push(r);
        }
        if (!records.length) return text("Nothing cataloged yet for that selection.");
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

  if (!options.canWrite) return;

  server.registerTool(
    "harvest_portal",
    {
      title: "Harvest portal",
      description:
        "Pull a city's full dataset listing into the catalog. Works in batches that fit one request; call again until done is true. restart starts over.",
      inputSchema: z.object({ city, restart: z.boolean().default(false) }),
    },
    async ({ city: c, restart }) => {
      try {
        return text(await harvest(c, 40000, restart));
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
        const result = await profile(c, id);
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
        return text({ saved: await writeEntry(c, id, fields) });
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
        await addLink({ city: city_a, sourceId: id_a }, { city: city_b, sourceId: id_b }, join_key, note ?? null);
        return text({ linked: true });
      } catch (e) {
        return failure(e);
      }
    },
  );
}
