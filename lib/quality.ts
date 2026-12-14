import type { Adapter, DatasetMeta, Portal } from "./types";

export type FlagKind = "stale" | "empty" | "broken" | "gappy" | "undocumented" | "placeholder_name" | "duplicate_suspect";

export interface Flag {
  kind: FlagKind;
  detail: string;
  provenance: "measured";
}

export interface ColumnProfile {
  field: string;
  nullRate: number;
  distinctInSample: number;
  examples: unknown[];
}

export interface Profile {
  rowCount: number | null;
  sampleSize: number;
  columns: ColumnProfile[];
  dateRange: { field: string; min: string | null; max: string | null; source: "platform" | "sample" } | null;
  dataUpdatedAt: string | null;
  statedFrequency: string | null;
  error: string | null;
  sampleRequestUrl: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

/** Days between updates implied by a stated frequency, or null when it does not imply one. */
export function frequencyDays(frequency: string | null): number | null {
  if (!frequency) return null;
  const f = frequency.toLowerCase();
  const iso = /^r\/p(\d+)([dwmy])$/.exec(f);
  if (iso) return Number(iso[1]) * { d: 1, w: 7, m: 31, y: 366 }[iso[2] as "d" | "w" | "m" | "y"];
  if (/hour|real.?time|continu|daily|day/.test(f)) return 1;
  if (/week/.test(f)) return 7;
  if (/month/.test(f)) return 31;
  if (/quarter/.test(f)) return 92;
  if (/semi.?annual|bi.?annual|twice a year/.test(f)) return 183;
  if (/annual|year/.test(f)) return 366;
  return null;
}

const PLACEHOLDER = [/^service_[0-9a-f]{16,}$/i, /test/i, /^map\d/i, /^untitled/i, /^copy of/i, /_[0-9a-f]{32}$/i];

export function isPlaceholderName(title: string): boolean {
  return PLACEHOLDER.some((re) => re.test(title.trim()));
}

/** Title reduced to letters and digits, used to spot the same dataset published twice. */
export function titleKey(title: string): string {
  return title.toLowerCase().replace(/_[0-9a-f]{32}$/, "").replace(/[^a-z0-9]/g, "");
}

/** Flags that only need the listing metadata, so every harvested dataset gets them. */
export function metadataFlags(meta: DatasetMeta, now = Date.now()): Flag[] {
  const flags: Flag[] = [];
  if (!meta.description || meta.description.length < 20) {
    flags.push({ kind: "undocumented", detail: meta.description ? "Description is under 20 characters." : "No description.", provenance: "measured" });
  } else if (titleKey(meta.description) === titleKey(meta.title)) {
    flags.push({ kind: "undocumented", detail: "The description only repeats the title.", provenance: "measured" });
  }
  if (isPlaceholderName(meta.title)) {
    flags.push({ kind: "placeholder_name", detail: `"${meta.title}" looks like a test, copy, or system-generated name.`, provenance: "measured" });
  }
  const updated = meta.dataUpdatedAt ? Date.parse(meta.dataUpdatedAt) : NaN;
  if (Number.isFinite(updated)) {
    const ageDays = Math.floor((now - updated) / DAY);
    const expected = frequencyDays(meta.statedFrequency);
    if (expected !== null && ageDays > expected * 2 && ageDays > 2) {
      flags.push({
        kind: "stale",
        detail: `Stated to update ${meta.statedFrequency}, but data last changed ${ageDays} days ago (${meta.dataUpdatedAt!.slice(0, 10)}).`,
        provenance: "measured",
      });
    } else if (expected === null && ageDays > 365) {
      flags.push({
        kind: "stale",
        detail: `Data last changed ${ageDays} days ago (${meta.dataUpdatedAt!.slice(0, 10)}), with no stated update schedule.`,
        provenance: "measured",
      });
    }
  }
  return flags;
}

function isDateType(type: string): boolean {
  return /date|time|calendar/i.test(type);
}

/** Samples the dataset's rows and measures how complete and current it is. */
export async function profileDataset(
  adapter: Adapter,
  portal: Portal,
  meta: DatasetMeta,
  sampleSize = 500,
  now = Date.now(),
): Promise<{ profile: Profile; flags: Flag[] }> {
  const flags = metadataFlags(meta, now);
  const profile: Profile = {
    rowCount: null,
    sampleSize: 0,
    columns: [],
    dateRange: null,
    dataUpdatedAt: meta.dataUpdatedAt,
    statedFrequency: meta.statedFrequency,
    error: null,
    sampleRequestUrl: null,
  };
  if (!meta.apiUrl) {
    profile.error = "No queryable rows: the dataset is a file download or a map only.";
    return { profile, flags };
  }
  try {
    profile.rowCount = await adapter.count(portal, meta);
    const sample = await adapter.rows(portal, meta, { limit: sampleSize });
    profile.sampleRequestUrl = sample.requestUrl;
    profile.sampleSize = sample.rows.length;
    const fields = meta.columns.length ? meta.columns.map((c) => c.field) : Object.keys(sample.rows[0] ?? {});
    profile.columns = fields.map((field) => {
      const values = sample.rows.map((r) => r[field]);
      const present = values.filter((v) => v !== null && v !== undefined && v !== "");
      const distinct = new Set(present.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))));
      return {
        field,
        nullRate: values.length ? Number((1 - present.length / values.length).toFixed(3)) : 1,
        distinctInSample: distinct.size,
        examples: [...distinct].slice(0, 3).map((v) => (v.length > 80 ? `${v.slice(0, 80)}...` : v)),
      };
    });
    const dateColumn = meta.columns.find((c) => isDateType(c.type) && !/edit|creat|^ts$|modif/i.test(c.field)) ?? meta.columns.find((c) => isDateType(c.type));
    if (dateColumn) {
      const platformRange = adapter.dateRange ? await adapter.dateRange(portal, meta, dateColumn.field).catch(() => null) : null;
      if (platformRange) {
        profile.dateRange = { field: dateColumn.field, ...platformRange, source: "platform" };
      } else {
        const dates = sample.rows.map((r) => r[dateColumn.field]).filter((v): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v))).sort();
        profile.dateRange = { field: dateColumn.field, min: dates[0] ?? null, max: dates[dates.length - 1] ?? null, source: "sample" };
      }
    }
  } catch (error) {
    profile.error = (error as Error).message;
    flags.push({ kind: "broken", detail: `Rows could not be read: ${profile.error.slice(0, 160)}`, provenance: "measured" });
    return { profile, flags };
  }
  if (profile.rowCount === 0) flags.push({ kind: "empty", detail: "The dataset has zero rows.", provenance: "measured" });
  const gappy = profile.columns.filter((c) => c.nullRate > 0.5);
  if (profile.sampleSize > 0 && gappy.length) {
    flags.push({
      kind: "gappy",
      detail: `${gappy.length} of ${profile.columns.length} columns are more than half empty in a ${profile.sampleSize}-row sample: ${gappy.slice(0, 8).map((c) => c.field).join(", ")}${gappy.length > 8 ? ", ..." : ""}.`,
      provenance: "measured",
    });
  }
  return { profile, flags };
}
