import { fetchJson, plainText, withParams } from "../http";
import type { Adapter, Column, DatasetMeta, FetchedDataset, Portal } from "../types";

const CATALOG = "https://api.us.socrata.com/api/catalog/v1";

interface SocrataResult {
  resource: {
    id: string;
    name: string;
    description?: string | null;
    attribution?: string | null;
    type: string;
    createdAt?: string | null;
    updatedAt?: string | null;
    data_updated_at?: string | null;
    metadata_updated_at?: string | null;
    columns_name?: string[];
    columns_field_name?: string[];
    columns_datatype?: string[];
    columns_description?: string[];
  };
  classification?: {
    domain_category?: string | null;
    categories?: string[];
    domain_tags?: string[];
    tags?: string[];
    domain_metadata?: { key: string; value: string }[];
  };
  metadata?: { domain?: string; license?: string };
  permalink?: string;
  link?: string;
  owner?: { display_name?: string };
}

function headers(): Record<string, string> {
  const token = process.env.SOCRATA_APP_TOKEN;
  return token ? { "X-App-Token": token } : {};
}

function toMeta(portal: Portal, r: SocrataResult): DatasetMeta {
  const res = r.resource;
  const names = res.columns_name ?? [];
  const columns: Column[] = names
    .map((name, i) => ({
      name,
      field: res.columns_field_name?.[i] ?? name,
      type: res.columns_datatype?.[i] ?? "unknown",
      description: res.columns_description?.[i] || null,
    }))
    // Socrata adds region-lookup columns automatically; they are not part of the city's data.
    .filter((c) => !c.field.startsWith(":@computed"));
  const domainMeta = r.classification?.domain_metadata ?? [];
  const frequency =
    domainMeta.find((m) => /data-change-frequency/i.test(m.key))?.value ||
    domainMeta.find((m) => /frequency/i.test(m.key))?.value ||
    null;
  const publisher =
    domainMeta.find((m) => /department/i.test(m.key))?.value || res.attribution || r.owner?.display_name || null;
  const domain = r.metadata?.domain ?? portal.endpoint;
  return {
    city: portal.city,
    platform: "socrata",
    sourceId: res.id,
    title: res.name,
    description: plainText(res.description),
    tags: [...(r.classification?.domain_tags ?? []), ...(r.classification?.tags ?? [])],
    category: r.classification?.domain_category ?? r.classification?.categories?.[0] ?? null,
    publisher,
    license: r.metadata?.license ?? null,
    sourceUrl: r.link ?? r.permalink ?? `https://${domain}/d/${res.id}`,
    apiUrl: `https://${domain}/resource/${res.id}.json`,
    createdAt: res.createdAt ?? null,
    dataUpdatedAt: res.data_updated_at ?? res.updatedAt ?? null,
    metadataUpdatedAt: res.metadata_updated_at ?? null,
    statedFrequency: frequency,
    columns,
    complete: true,
  };
}

async function catalog(portal: Portal, params: Record<string, string | number | undefined>) {
  const url = withParams(CATALOG, {
    domains: portal.endpoint,
    search_context: portal.endpoint,
    only: "dataset",
    ...params,
  });
  return fetchJson<{ results: SocrataResult[]; resultSetSize: number }>(url, { headers: headers() });
}

export const socrata: Adapter = {
  async search(portal, query, limit) {
    const body = await catalog(portal, { q: query, limit });
    return body.results.map((r) => ({ meta: toMeta(portal, r), raw: r }));
  },

  async listPage(portal, offset, pageSize) {
    const body = await catalog(portal, { limit: pageSize, offset, order: "name" });
    const items: FetchedDataset[] = body.results.map((r) => ({ meta: toMeta(portal, r), raw: r }));
    const next = offset + items.length < body.resultSetSize && items.length > 0 ? offset + items.length : null;
    return { items, next, total: body.resultSetSize };
  },

  async get(portal, sourceId) {
    const body = await catalog(portal, { ids: sourceId });
    const r = body.results[0];
    if (!r) throw new Error(`No Socrata dataset ${sourceId} on ${portal.endpoint}`);
    return { meta: toMeta(portal, r), raw: r };
  },

  async rows(_portal, meta, { limit, filter, fields, order, groupBy, offset }) {
    if (!meta.apiUrl) throw new Error("This dataset has no row API.");
    // Grouped counts: one row per value of the field, largest first unless an order is given.
    const select = groupBy ? (fields?.length ? fields.join(",") : `${groupBy}, count(*) as n`) : fields?.length ? fields.join(",") : undefined;
    const requestUrl = withParams(meta.apiUrl, {
      $limit: limit,
      $offset: offset || undefined,
      $where: filter,
      $select: select,
      $group: groupBy,
      $order: order ?? (groupBy && !fields?.length ? "n DESC" : undefined),
    });
    const rows = await fetchJson<Record<string, unknown>[]>(requestUrl, { headers: headers() });
    return { rows, requestUrl };
  },

  async count(_portal, meta, filter) {
    if (!meta.apiUrl) return null;
    const url = withParams(meta.apiUrl, { $select: "count(*) as n", $where: filter });
    const body = await fetchJson<{ n: string }[]>(url, { headers: headers() });
    return body[0] ? Number(body[0].n) : 0;
  },

  async dateRange(_portal, meta, field) {
    if (!meta.apiUrl) return null;
    const url = withParams(meta.apiUrl, { $select: `min(${field}) as lo, max(${field}) as hi` });
    const body = await fetchJson<{ lo?: string; hi?: string }[]>(url, { headers: headers() });
    return { min: body[0]?.lo ?? null, max: body[0]?.hi ?? null };
  },
};
