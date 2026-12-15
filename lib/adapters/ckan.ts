import { fetchJson, plainText, withParams } from "../http";
import type { Adapter, Column, DatasetMeta, Portal } from "../types";

interface CkanResource {
  id: string;
  name?: string;
  format?: string;
  url?: string;
  datastore_active?: boolean;
  last_modified?: string | null;
  metadata_modified?: string | null;
}

interface CkanPackage {
  id: string;
  name: string;
  title: string;
  notes?: string | null;
  tags?: { name: string; display_name?: string }[];
  groups?: { display_name?: string; title?: string }[];
  organization?: { title?: string } | null;
  license_title?: string | null;
  metadata_created?: string | null;
  metadata_modified?: string | null;
  accrualPeriodicity?: string | null;
  frequency?: string | null;
  extras?: { key: string; value: string }[];
  resources?: CkanResource[];
  url?: string | null;
}

interface DatastoreField {
  id: string;
  type: string;
  info?: { label?: string; notes?: string };
}

function api(portal: Portal, action: string, params: Record<string, string | number | undefined>) {
  return withParams(`${portal.endpoint}/api/3/action/${action}`, params);
}

async function call<T>(portal: Portal, action: string, params: Record<string, string | number | undefined>) {
  const body = await fetchJson<{ success: boolean; result: T; error?: unknown }>(api(portal, action, params));
  if (!body.success) throw new Error(`CKAN ${action} failed: ${JSON.stringify(body.error)}`);
  return body.result;
}

/** The resource whose rows can be queried through the CKAN datastore, if any. */
function datastoreResource(pkg: CkanPackage): CkanResource | null {
  const active = (pkg.resources ?? []).filter((r) => r.datastore_active);
  return active.find((r) => /csv/i.test(r.format ?? "")) ?? active[0] ?? null;
}

function extra(pkg: CkanPackage, key: string): string | null {
  return pkg.extras?.find((e) => e.key === key)?.value ?? null;
}

function toMeta(portal: Portal, pkg: CkanPackage, columns: Column[] | null): DatasetMeta {
  const resource = datastoreResource(pkg);
  const frequency = pkg.accrualPeriodicity ?? pkg.frequency ?? extra(pkg, "dcat_accrualPeriodicity") ?? null;
  return {
    city: portal.city,
    platform: "ckan",
    sourceId: pkg.name,
    title: pkg.title,
    description: plainText(pkg.notes),
    tags: (pkg.tags ?? []).map((t) => t.display_name ?? t.name),
    category: pkg.groups?.[0]?.display_name ?? pkg.groups?.[0]?.title ?? null,
    publisher: pkg.organization?.title ?? null,
    license: pkg.license_title ?? null,
    sourceUrl: `${portal.endpoint}/dataset/${pkg.name}`,
    apiUrl: resource ? api(portal, "datastore_search", { resource_id: resource.id }) : null,
    createdAt: extra(pkg, "dcat_issued") ?? pkg.metadata_created ?? null,
    dataUpdatedAt: extra(pkg, "dcat_modified") ?? resource?.last_modified ?? null,
    metadataUpdatedAt: pkg.metadata_modified ?? null,
    statedFrequency: frequency && frequency !== "other" ? frequency : null,
    columns: columns ?? [],
    complete: columns !== null,
  };
}

function resourceId(meta: DatasetMeta): string {
  if (!meta.apiUrl) throw new Error("This dataset has no queryable table on the CKAN datastore.");
  const id = new URL(meta.apiUrl).searchParams.get("resource_id");
  if (!id) throw new Error("Missing datastore resource id.");
  return id;
}

export const ckan: Adapter = {
  async search(portal, query, limit) {
    const result = await call<{ results: CkanPackage[] }>(portal, "package_search", { q: query, rows: limit });
    return result.results.map((pkg) => ({ meta: toMeta(portal, pkg, null), raw: pkg }));
  },

  async listPage(portal, offset, pageSize) {
    const result = await call<{ count: number; results: CkanPackage[] }>(portal, "package_search", {
      rows: pageSize,
      start: offset,
      sort: "name asc",
    });
    const items = result.results.map((pkg) => ({ meta: toMeta(portal, pkg, null), raw: pkg }));
    const next = offset + items.length < result.count && items.length > 0 ? offset + items.length : null;
    return { items, next, total: result.count };
  },

  async get(portal, sourceId) {
    const pkg = await call<CkanPackage>(portal, "package_show", { id: sourceId });
    const resource = datastoreResource(pkg);
    let columns: Column[] = [];
    let fields: DatastoreField[] = [];
    if (resource) {
      const ds = await call<{ fields: DatastoreField[] }>(portal, "datastore_search", {
        resource_id: resource.id,
        limit: 0,
      });
      fields = ds.fields;
      columns = fields
        .filter((f) => f.id !== "_id")
        .map((f) => ({
          name: f.info?.label || f.id,
          field: f.id,
          type: f.type,
          description: f.info?.notes || null,
        }));
    }
    return { meta: toMeta(portal, pkg, columns), raw: { package: pkg, datastoreFields: fields } };
  },

  async rows(portal, meta, { limit, filter, fields, offset }) {
    const requestUrl = api(portal, "datastore_search", {
      resource_id: resourceId(meta),
      limit,
      offset: offset || undefined,
      q: filter,
      fields: fields?.length ? fields.join(",") : undefined,
    });
    const body = await fetchJson<{ result: { records: Record<string, unknown>[] } }>(requestUrl);
    const rows = body.result.records.map(({ _id, ...rest }) => rest);
    return { rows, requestUrl };
  },

  async count(portal, meta, filter) {
    if (!meta.apiUrl) return null;
    const result = await call<{ total: number }>(portal, "datastore_search", {
      resource_id: resourceId(meta),
      limit: 0,
      q: filter,
    });
    return result.total;
  },
};
