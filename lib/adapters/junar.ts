/**
 * Junar portals. Junar's documented API (api.<portal>/api/v2, with an auth key) is not
 * reachable for Palo Alto, so this reads what the portal's own web pages use: the search
 * pages for the listing, each dataset page for its metadata, and the /rest/datastreams
 * endpoint the page's table calls for rows. None of these need a key.
 */
import { UpstreamError, fetchJson, plainText, withParams } from "../http";
import type { Adapter, Column, DatasetMeta, FetchedDataset, Portal } from "../types";

const KINDS = ["dataviews", "datasets"] as const;
type Kind = (typeof KINDS)[number];

interface Listed {
  kind: Kind;
  id: string;
  url: string;
  title: string;
  description: string | null;
  category: string | null;
}

interface JunarCell {
  fStr?: string;
  fNum?: number;
  fType?: string;
  fHeader?: boolean;
}

interface JunarTable {
  fType: string;
  fArray: JunarCell[];
  fRows: number;
  fCols: number;
  fLength?: number;
  fTimestamp?: number;
}

/** The portal intermittently answers 500 or an empty page; try a few times before giving up. */
async function fetchTextRetry(url: string, attempts = 3): Promise<string> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetchText(url);
    } catch (error) {
      last = error;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw last;
}

async function fetchText(url: string, timeoutMs = 45000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { headers: { "User-Agent": "civic-cataloger/0.1 (open data catalog tool)" }, signal: controller.signal });
    if (!response.ok) throw new UpstreamError(`HTTP ${response.status}`, url, response.status);
    return await response.text();
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError(`Request failed: ${(error as Error).message}`, url, null);
  } finally {
    clearTimeout(timer);
  }
}

function decode(s: string): string {
  return s
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

export function parseSearchPage(html: string, endpoint: string): Listed[] {
  const out: Listed[] = [];
  for (const panel of html.split('<div class="panel clearfix">').slice(1)) {
    const link = /<h2>\s*<a[^>]*href="([^"]*\/(dataviews|datasets)\/(\d+)\/[^"]*)"[^>]*>[\s\S]*?<strong>([\s\S]*?)<\/strong>/.exec(panel);
    if (!link) continue;
    const after = panel.slice(panel.indexOf("</h2>"));
    const p = /<p>([\s\S]*?)<\/p>/.exec(after);
    const cat = /<ul class="top-tags">[\s\S]*?<a [^>]*>([\s\S]*?)<\/a>/.exec(panel);
    const path = link[1].replace(/^https?:\/\/[^/]+/, "");
    out.push({
      kind: link[2] as Kind,
      id: link[3],
      url: `${endpoint}${path}`,
      title: decode(link[4]),
      description: p ? plainText(decode(p[1])) : null,
      category: cat ? decode(cat[1]) : null,
    });
  }
  return out;
}

function listedMeta(portal: Portal, item: Listed): DatasetMeta {
  return {
    city: portal.city,
    platform: "junar",
    sourceId: `${item.kind}-${item.id}`,
    title: item.title,
    description: item.description,
    tags: [],
    category: item.category,
    publisher: portal.name,
    license: null,
    sourceUrl: item.url,
    apiUrl: null,
    createdAt: null,
    dataUpdatedAt: null,
    metadataUpdatedAt: null,
    statedFrequency: null,
    columns: [],
    complete: false,
  };
}

function jsField(html: string, name: string): string | null {
  const m = new RegExp(`\\b${name}:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(html);
  if (!m) return null;
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return m[1];
  }
}

function article(html: string, cls: string): string | null {
  const m = new RegExp(`<article class="${cls}[^"]*">([\\s\\S]*?)</article>`).exec(html);
  return m ? m[1] : null;
}

function articleText(html: string, cls: string): string | null {
  const a = article(html, cls);
  if (!a) return null;
  const p = /<p>([\s\S]*?)<\/p>/.exec(a);
  return p ? plainText(decode(p[1])) : null;
}

function parseLocalDate(text: string | null): string | null {
  if (!text) return null;
  const t = Date.parse(text.replace(/,(?=\s*\d{1,2}:)/, ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function parseDetailPage(html: string, portal: Portal, kind: Kind, id: string, url: string) {
  const title = jsField(html, "title") ?? decode(/<title>([\s\S]*?)(?:&middot;|<\/title>)/.exec(html)?.[1] ?? id);
  const rawDescription = jsField(html, "description") ?? /<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? null;
  const revision = jsField(html, "datastream_revision_id");
  const tagsBlock = article(html, "tags") ?? "";
  const tags = [...tagsBlock.matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map((m) => decode(m[1])).filter(Boolean);
  const category = decode(/<a href="\/search\/\?category=[^"]*" class="item first-term"[^>]*>([\s\S]*?)<\/a>/.exec(html)?.[1] ?? "") || null;
  const frequency = articleText(html, "updateFrequency");
  const lastPublished = /<div id="id_lastModified">[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? null;
  const meta: DatasetMeta = {
    city: portal.city,
    platform: "junar",
    sourceId: `${kind}-${id}`,
    title,
    description: plainText(rawDescription ? decode(rawDescription) : null),
    tags,
    category,
    publisher: portal.name,
    license: "Open Data Commons Public Domain Dedication and License (portal default)",
    sourceUrl: jsField(html, "permaLink")?.replace(/^http:/, "https:") ?? url,
    apiUrl: revision ? `${portal.endpoint}/rest/datastreams/${revision}/data.json/` : null,
    createdAt: jsField(html, "createdAt"),
    dataUpdatedAt: parseLocalDate(lastPublished ? plainText(lastPublished) : null),
    metadataUpdatedAt: null,
    statedFrequency: frequency,
    columns: [],
    complete: true,
  };
  return { meta, guid: jsField(html, "guid"), revision };
}

function table(body: JunarTable): { headers: string[]; rows: Record<string, unknown>[] } {
  const cells = body.fArray ?? [];
  const cols = body.fCols || 1;
  const headerCells = cells.slice(0, cols).every((c) => c.fHeader) ? cells.slice(0, cols) : [];
  const headers = headerCells.length ? headerCells.map((c, i) => c.fStr?.trim() || `column${i}`) : Array.from({ length: cols }, (_, i) => `column${i}`);
  const dataCells = cells.slice(headerCells.length);
  const rows: Record<string, unknown>[] = [];
  for (let i = 0; i + cols <= dataCells.length; i += cols) {
    const row: Record<string, unknown> = {};
    headers.forEach((h, j) => {
      const c = dataCells[i + j];
      row[h] = c?.fNum ?? (c?.fStr === "" ? null : c?.fStr) ?? null;
    });
    rows.push(row);
  }
  return { headers, rows };
}

async function invoke(meta: DatasetMeta, params: Record<string, string | number | undefined>) {
  if (!meta.apiUrl) throw new Error("This item is a file or page on the portal, not a queryable table.");
  const requestUrl = withParams(meta.apiUrl, params);
  const body = await fetchJson<JunarTable & { error_message?: string }>(requestUrl, { timeoutMs: 45000 });
  if (body.error_message) throw new UpstreamError(`Portal error: ${body.error_message}`, requestUrl, null);
  return { body, requestUrl };
}

/**
 * Which data rows a page holds. The portal's page N (size L, header included) holds rows
 * N*L-1 to N*L+L-3 from page 1 on, and rows 0 to L-2 on page 0, so row N*L-2 (N >= 2) is on no page.
 */
export function pageSpan(page: number, size: number): [number, number] {
  const start = page === 0 ? 0 : page * size - 1;
  return [start, start + size - 2];
}

/** The page of this size that holds the row, or null when the row falls in a gap. */
export function pageFor(index: number, size: number): number | null {
  const page = index < size - 1 ? 0 : Math.floor((index + 1) / size);
  const [start, end] = pageSpan(page, size);
  return index >= start && index <= end ? page : null;
}

/** One row by position, read with a small page size whose gaps fall elsewhere. */
async function rowAt(meta: DatasetMeta, index: number, filter?: string) {
  for (const size of [7, 9, 11, 13]) {
    const page = pageFor(index, size);
    if (page === null) continue;
    const { body } = await invoke(meta, { limit: size, page, filter0: filter });
    return { row: table(body).rows[index - pageSpan(page, size)[0]] ?? null, total: totalRows(body) };
  }
  return { row: null, total: Infinity };
}

/** Data rows in the table; the portal's figure counts the header line too (2159 for the 2158-row pavement table). */
function totalRows(body: JunarTable) {
  return body.fLength == null ? Infinity : Math.max(0, body.fLength - 1);
}

export const junar: Adapter = {
  async search(portal, query, limit) {
    const html = await fetchTextRetry(withParams(`${portal.endpoint}/search/`, { q: query }));
    return parseSearchPage(html, portal.endpoint)
      .slice(0, limit)
      .map((item) => ({ meta: listedMeta(portal, item), raw: { listing: item } }));
  },

  /** offset counts search pages here; the portal serves ten items per page. */
  async listPage(portal, offset) {
    const url = withParams(`${portal.endpoint}/search/`, { q: "%", page: offset + 1 });
    let items = parseSearchPage(await fetchTextRetry(url), portal.endpoint);
    // The portal sometimes returns an empty page that has results on the next try.
    for (let i = 0; i < 2 && !items.length; i++) items = parseSearchPage(await fetchTextRetry(url), portal.endpoint);
    const fetched: FetchedDataset[] = items.map((item) => ({ meta: listedMeta(portal, item), raw: { listing: item } }));
    return { items: fetched, next: items.length ? offset + 1 : null, total: null };
  },

  async get(portal, sourceId) {
    const m = /^(dataviews|datasets)-(\d+)$/.exec(sourceId);
    if (!m) throw new Error(`Junar ids look like "dataviews-251890"; got "${sourceId}".`);
    const kind = m[1] as Kind;
    // The portal needs a name segment after the id; any value works.
    const url = `${portal.endpoint}/${kind}/${m[2]}/view/`;
    const html = await fetchTextRetry(url);
    const { meta, guid, revision } = parseDetailPage(html, portal, kind, m[2], url);
    let columns: Column[] = [];
    let sample: JunarTable | null = null;
    if (meta.apiUrl) {
      try {
        const { body } = await invoke(meta, { limit: 1, page: 0 });
        sample = body;
        columns = table(body).headers.map((h) => ({ name: h, field: h, type: "text", description: null }));
      } catch {
        // Some views fail to render on the portal itself; profiling reports it as broken.
      }
    }
    return { meta: { ...meta, columns }, raw: { guid, revision, page: url, firstRows: sample } };
  },

  async rows(_portal, meta, { limit, filter, offset = 0 }) {
    const rows: Record<string, unknown>[] = [];
    let firstUrl = "";
    let total = Infinity;
    // Read through pages of up to 99 rows; the portal never returns the row just before page 2, 3, ...,
    // so each of those is fetched on its own (see pageSpan). Past the end it repeats rows, so stop at its total.
    for (let index = offset; rows.length < limit && index < total; ) {
      const size = Math.min(100, limit + 1);
      const page = pageFor(index, size);
      if (page === null) {
        const found = await rowAt(meta, index, filter);
        total = Math.min(total, found.total);
        if (!found.row || index >= total) break;
        rows.push(found.row);
        index++;
        continue;
      }
      const { body, requestUrl } = await invoke(meta, { limit: size, page, filter0: filter });
      if (!firstUrl) firstUrl = requestUrl;
      total = Math.min(total, totalRows(body));
      const got = table(body).rows;
      const [start] = pageSpan(page, size);
      rows.push(...got.slice(index - start, Math.max(0, total - start)));
      if (got.length < size - 1) break;
      index = start + got.length;
    }
    const walked = limit > 99 || offset > 0;
    return { rows: rows.slice(0, limit), requestUrl: firstUrl + (walked ? " (and following pages)" : "") };
  },

  async count(_portal, meta, filter) {
    if (!meta.apiUrl) return null;
    const { body } = await invoke(meta, { limit: 1, page: 0, filter0: filter });
    const total = totalRows(body);
    return Number.isFinite(total) ? total : null;
  },
};
