import { beforeAll, expect, test } from "vitest";
import type { DatasetMeta } from "@/lib/types";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

let catalog: typeof import("@/lib/catalog");

function meta(sourceId: string, title: string): DatasetMeta {
  return {
    city: "palo-alto", platform: "junar", sourceId, title, description: "A description that is long enough to count.",
    tags: [], category: null, publisher: null, license: null, sourceUrl: "u", apiUrl: null, createdAt: null,
    dataUpdatedAt: null, metadataUpdatedAt: null, statedFrequency: null, columns: [], complete: false,
  };
}

beforeAll(async () => {
  catalog = await import("@/lib/catalog");
  for (const [id, title] of [
    ["datasets-1", "Tree Inventory"],
    ["dataviews-2", "Tree Inventory"],
    ["dataviews-3", "Street Lights"],
    ["dataviews-4", "Street-Lights"],
  ]) await catalog.saveDataset({ meta: meta(id, title), raw: null });
});

test("a Junar file and the table built from it are not duplicates; two tables with one title are", async () => {
  const items = await catalog.listCatalog("palo-alto");
  const dup = (id: string) => items.find((i) => i.sourceId === id)!.flags.some((f) => f.kind === "duplicate_suspect");
  expect(dup("datasets-1")).toBe(false);
  expect(dup("dataviews-2")).toBe(false);
  expect(dup("dataviews-3")).toBe(true);
  expect(dup("dataviews-4")).toBe(true);
});
