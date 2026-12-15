import { fetchJson, isoFromMillis, plainText, withParams } from "../http";
import type { Adapter, Column, DatasetMeta, Portal } from "../types";

const SEARCH = "https://www.arcgis.com/sharing/rest/search";
const ITEM = "https://www.arcgis.com/sharing/rest/content/items";
const SERVICE_TYPES = '(type:"Feature Service" OR type:"Map Service")';

interface ArcgisItem {
  id: string;
  title: string;
  name?: string | null;
  type: string;
  snippet?: string | null;
  description?: string | null;
  tags?: string[];
  categories?: string[];
  owner?: string;
  licenseInfo?: string | null;
  accessInformation?: string | null;
  created?: number;
  modified?: number;
  url?: string | null;
}

interface ArcgisField {
  name: string;
  type: string;
  alias?: string;
  description?: string | null;
}

interface ArcgisLayer {
  id: number;
  name: string;
  description?: string;
  geometryType?: string;
  fields?: ArcgisField[];
  editingInfo?: { lastEditDate?: number | null; dataLastEditDate?: number | null };
  maxRecordCount?: number;
}

interface ArcgisService {
  serviceDescription?: string;
  description?: string;
  layers?: { id: number; name: string }[];
  tables?: { id: number; name: string }[];
  editingInfo?: { lastEditDate?: number | null };
}

/** Turns field descriptions ArcGIS stores as JSON strings into plain text. */
function fieldDescription(field: ArcgisField): string | null {
  if (!field.description) return null;
  try {
    const parsed = JSON.parse(field.description) as { value?: string };
    return parsed.value || null;
  } catch {
    return field.description;
  }
}

function toMeta(portal: Portal, item: ArcgisItem, layer: ArcgisLayer | null, service: ArcgisService | null): DatasetMeta {
  const columns: Column[] = (layer?.fields ?? []).map((f) => ({
    name: f.alias && f.alias !== f.name ? `${f.alias}` : f.name,
    field: f.name,
    type: f.type.replace("esriFieldType", "").toLowerCase(),
    description: fieldDescription(f),
  }));
  const description = plainText(item.description) ?? plainText(item.snippet) ?? plainText(service?.serviceDescription) ?? plainText(layer?.description) ?? null;
  const lastEdit = layer?.editingInfo?.dataLastEditDate ?? layer?.editingInfo?.lastEditDate ?? service?.editingInfo?.lastEditDate ?? null;
  const layerId = layer?.id ?? service?.layers?.[0]?.id ?? service?.tables?.[0]?.id ?? 0;
  return {
    city: portal.city,
    platform: "arcgis",
    sourceId: item.id,
    title: item.title,
    description,
    tags: item.tags ?? [],
    category: item.categories?.[0] ?? null,
    // The item owner is a staff login, not a publisher; fall back to the city.
    publisher: plainText(item.accessInformation) || portal.name,
    license: plainText(item.licenseInfo),
    sourceUrl: `https://www.arcgis.com/home/item.html?id=${item.id}`,
    apiUrl: item.url ? `${item.url.replace(/\/$/, "")}/${layerId}` : null,
    createdAt: isoFromMillis(item.created),
    dataUpdatedAt: isoFromMillis(lastEdit ?? undefined),
    metadataUpdatedAt: isoFromMillis(item.modified),
    statedFrequency: null,
    columns,
    complete: layer !== null || !item.url,
  };
}

function searchQuery(portal: Portal, terms?: string): string {
  const base = `orgid:${portal.endpoint} ${SERVICE_TYPES}`;
  return terms ? `${terms} AND ${base}` : base;
}

function layerUrl(meta: DatasetMeta, layer?: number): string {
  if (!meta.apiUrl) throw new Error("This dataset has no service to query.");
  return layer === undefined ? meta.apiUrl : meta.apiUrl.replace(/\/\d+$/, `/${layer}`);
}

export const arcgis: Adapter = {
  async search(portal, query, limit) {
    const url = withParams(SEARCH, { q: searchQuery(portal, query), num: limit, f: "json" });
    const body = await fetchJson<{ results: ArcgisItem[] }>(url);
    return body.results.map((item) => ({ meta: toMeta(portal, item, null, null), raw: { item } }));
  },

  async listPage(portal, offset, pageSize) {
    const url = withParams(SEARCH, {
      q: searchQuery(portal),
      num: pageSize,
      start: offset + 1,
      sortField: "title",
      sortOrder: "asc",
      f: "json",
    });
    const body = await fetchJson<{ total: number; nextStart: number; results: ArcgisItem[] }>(url);
    const items = body.results.map((item) => ({ meta: toMeta(portal, item, null, null), raw: { item } }));
    const next = body.nextStart > 0 ? body.nextStart - 1 : null;
    return { items, next, total: body.total };
  },

  async get(portal, sourceId) {
    const item = await fetchJson<ArcgisItem>(withParams(`${ITEM}/${sourceId}`, { f: "json" }));
    let service: ArcgisService | null = null;
    let layer: ArcgisLayer | null = null;
    if (item.url) {
      const base = item.url.replace(/\/$/, "");
      service = await fetchJson<ArcgisService>(withParams(base, { f: "json" }));
      const first = service.layers?.[0] ?? service.tables?.[0];
      if (first) layer = await fetchJson<ArcgisLayer>(withParams(`${base}/${first.id}`, { f: "json" }));
    }
    return { meta: toMeta(portal, item, layer, service), raw: { item, service, layer } };
  },

  async rows(_portal, meta, { limit, filter, fields, order, layer, offset }) {
    const requestUrl = withParams(`${layerUrl(meta, layer)}/query`, {
      where: filter || "1=1",
      outFields: fields?.length ? fields.join(",") : "*",
      orderByFields: order,
      resultRecordCount: limit,
      resultOffset: offset || undefined,
      returnGeometry: "false",
      f: "json",
    });
    const body = await fetchJson<{ features: { attributes: Record<string, unknown> }[]; fields?: ArcgisField[] }>(requestUrl);
    const dateFields = new Set((body.fields ?? []).filter((f) => f.type === "esriFieldTypeDate").map((f) => f.name));
    const rows = body.features.map((f) => {
      const row: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(f.attributes)) {
        row[key] = dateFields.has(key) ? isoFromMillis(value) : value;
      }
      return row;
    });
    return { rows, requestUrl };
  },

  async count(_portal, meta, filter) {
    if (!meta.apiUrl) return null;
    const url = withParams(`${layerUrl(meta)}/query`, { where: filter || "1=1", returnCountOnly: "true", f: "json" });
    const body = await fetchJson<{ count: number }>(url);
    return body.count;
  },

  async dateRange(_portal, meta, field) {
    if (!meta.apiUrl) return null;
    const stats = JSON.stringify([
      { statisticType: "min", onStatisticField: field, outStatisticFieldName: "lo" },
      { statisticType: "max", onStatisticField: field, outStatisticFieldName: "hi" },
    ]);
    const url = withParams(`${layerUrl(meta)}/query`, { where: "1=1", outStatistics: stats, f: "json" });
    const body = await fetchJson<{ features: { attributes: { lo?: number | string; hi?: number | string } }[] }>(url);
    const a = body.features[0]?.attributes;
    const iso = (v: unknown) => (typeof v === "number" ? isoFromMillis(v) : typeof v === "string" ? v : null);
    return { min: iso(a?.lo), max: iso(a?.hi) };
  },
};
