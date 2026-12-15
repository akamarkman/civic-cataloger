export type Platform = "socrata" | "ckan" | "arcgis" | "junar";

/** Where a piece of metadata came from. */
export type Provenance = "city" | "measured" | "ai_inferred";

export interface Portal {
  /** Short slug that identifies this source in stored records, e.g. "palo-alto-gis". */
  city: string;
  name: string;
  /** The city this source belongs to; one city can publish through several sources. */
  place: string;
  /** Plain label for this source within its city, e.g. "City map layers". */
  sourceLabel: string;
  kind: "city" | "county" | "region";
  platform: Platform;
  /** Human-facing home of the portal. */
  homepage: string;
  /** Socrata: data domain. CKAN: API base. ArcGIS: organisation id. */
  endpoint: string;
  /** Place name in Library of Congress form, used in library records. */
  placeName: string;
  notes?: string;
}

export interface Column {
  name: string;
  /** The field name to use when querying. */
  field: string;
  type: string;
  description: string | null;
}

/** One dataset as the city publishes it, in a shape common to every platform. */
export interface DatasetMeta {
  city: string;
  platform: Platform;
  sourceId: string;
  title: string;
  description: string | null;
  tags: string[];
  category: string | null;
  publisher: string | null;
  license: string | null;
  /** Page a person can open. */
  sourceUrl: string;
  /** Base URL rows are fetched from, when the dataset has queryable rows. */
  apiUrl: string | null;
  createdAt: string | null;
  /** When the data (not just the description) last changed, as best the platform says. */
  dataUpdatedAt: string | null;
  metadataUpdatedAt: string | null;
  statedFrequency: string | null;
  columns: Column[];
  /** False when only the listing was fetched; columns may be missing. */
  complete: boolean;
}

export interface FetchedDataset {
  meta: DatasetMeta;
  /** The platform's own response, kept untouched. */
  raw: unknown;
}

export interface RowsResult {
  rows: Record<string, unknown>[];
  /** The exact request made, so the answer can be traced to its source. */
  requestUrl: string;
}

export interface ListPage {
  items: FetchedDataset[];
  next: number | null;
  total: number | null;
}

export interface Adapter {
  search(portal: Portal, query: string, limit: number): Promise<FetchedDataset[]>;
  listPage(portal: Portal, offset: number, pageSize: number): Promise<ListPage>;
  get(portal: Portal, sourceId: string): Promise<FetchedDataset>;
  rows(
    portal: Portal,
    meta: DatasetMeta,
    options: { limit: number; filter?: string; fields?: string[]; order?: string; layer?: number; groupBy?: string; offset?: number },
  ): Promise<RowsResult>;
  count(portal: Portal, meta: DatasetMeta, filter?: string): Promise<number | null>;
  /** Min and max of a date column computed by the platform, when it can. */
  dateRange?(portal: Portal, meta: DatasetMeta, field: string): Promise<{ min: string | null; max: string | null } | null>;
}
