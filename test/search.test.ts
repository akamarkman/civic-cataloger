import { beforeAll, expect, test } from "vitest";
import type { DatasetMeta } from "@/lib/types";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

let catalog: typeof import("@/lib/catalog");
let search: typeof import("@/lib/search");
let portals: typeof import("@/lib/portals");

function meta(city: string, sourceId: string, title: string, description: string | null, category: string | null = null): DatasetMeta {
  return {
    city, platform: city === "palo-alto-gis" ? "arcgis" : "junar", sourceId, title, description,
    tags: [], category, publisher: null, license: null, sourceUrl: `https://example.org/${sourceId}`, apiUrl: null, createdAt: null,
    dataUpdatedAt: null, metadataUpdatedAt: null, statedFrequency: null, columns: [], complete: false,
  };
}

beforeAll(async () => {
  catalog = await import("@/lib/catalog");
  search = await import("@/lib/search");
  portals = await import("@/lib/portals");
  for (const m of [
    meta("palo-alto", "dataviews-1", "2012 City of Palo Alto Employees Salaries", "Salaries by position", "Finance"),
    meta("palo-alto", "dataviews-2", "Street Trees", "Every city-maintained tree", "Environment"),
    meta("palo-alto-gis", "abc123", "PavementSection_Data", null),
    meta("san-francisco", "tkzw-k3nq", "Street Tree Inventory", "Trees in SF"),
  ]) await catalog.saveDataset({ meta: m, raw: null });
  await catalog.writeEntry("palo-alto-gis", "abc123", { summary: "One row per paved street segment, with construction year.", suggested_title: "Street Pavement Sections" });
});

test("a plural or a related everyday word finds what the city titled differently", async () => {
  expect(search.queryWords("Where are the potholes?")).toEqual(["pothole"]);
  expect(search.stem("salaries")).toBe("salar");
  const salaries = await search.searchSaved(["palo-alto"], search.queryWords("salary"), 10);
  expect(salaries.map((m) => m.sourceId)).toEqual(["dataviews-1"]);
  expect(await search.searchSaved(["palo-alto", "palo-alto-gis"], search.queryWords("potholes"), 10)).toEqual([]);
  const related = search.relatedWords("potholes");
  expect(related).toContain("pavement");
  const viaRelated = await search.searchSaved(["palo-alto", "palo-alto-gis"], related, 10);
  expect(viaRelated[0]).toMatchObject({ sourceId: "abc123", cataloged: true, suggestedTitle: "Street Pavement Sections" });
});

test("ranking puts datasets matching more of the words first, and stays inside the cities asked for", async () => {
  const found = await search.searchSaved(["palo-alto", "palo-alto-gis"], search.queryWords("street trees"), 10);
  expect(found[0].sourceId).toBe("dataviews-2");
  expect(found.every((m) => m.city !== "san-francisco")).toBe(true);
});

test("palo-alto means both of its sources; a source name means only that one", () => {
  expect(portals.sourcesFor("palo-alto").map((p) => p.city)).toEqual(["palo-alto", "palo-alto-gis"]);
  expect(portals.sourcesFor("Palo Alto, CA").map((p) => p.city)).toEqual(["palo-alto", "palo-alto-gis"]);
  expect(portals.sourcesFor("palo-alto-portal").map((p) => p.city)).toEqual(["palo-alto"]);
  expect(portals.sourcesFor("palo-alto-gis").map((p) => p.city)).toEqual(["palo-alto-gis"]);
  expect(portals.sourcesFor("SF").map((p) => p.city)).toEqual(["san-francisco"]);
  expect(() => portals.sourcesFor("atlantis")).toThrow(/Use one of: palo-alto, san-francisco, san-jose/);
});

test("a dataset id under a two-source city goes to the source that holds it", async () => {
  expect(await catalog.resolveSource("palo-alto", "abc123")).toBe("palo-alto-gis");
  expect(await catalog.resolveSource("palo-alto", "dataviews-2")).toBe("palo-alto");
  expect(await catalog.resolveSource("palo-alto", "dataviews-999")).toBe("palo-alto");
  expect(await catalog.resolveSource("palo-alto", "0123456789abcdef")).toBe("palo-alto-gis");
});

test("city totals add up their sources, and a description that is missing counts as missing", async () => {
  const s = await catalog.placeStatus("palo-alto");
  expect(s).toMatchObject({ datasets: 3, cataloged: 1, missingDescription: 1 });
  expect("sources" in s && s.sources.map((p) => p.source)).toEqual(["palo-alto-portal", "palo-alto-gis"]);
});

test("portal boilerplate is stripped from city descriptions", () => {
  const sf = "Note 9/9/2026: This dataset was updated in place.\n\nA. SUMMARY\nA list of street trees.\n\nB. HOW THE DATASET IS CREATED\nFrom the asset system.";
  expect(search.cleanDescription(sf)).toBe("A list of street trees.");
  expect(search.cleanDescription("Dataset Update (July 31, 2025): new system.\n\nStreet tree removal notices.")).toBe("Street tree removal notices.");
  expect(search.cleanDescription("Plain description.")).toBe("Plain description.");
});

test("every Bay Area source has a unique key, and two-source places get a -portal name for their main portal", () => {
  const keys = portals.PORTALS.map((p) => p.city);
  expect(new Set(keys).size).toBe(keys.length);
  expect(portals.PLACES.length).toBeGreaterThan(30);
  expect(portals.sourcesFor("berkeley").map((p) => p.platform)).toEqual(["socrata", "arcgis"]);
  expect(portals.sourcesFor("berkeley-portal").map((p) => p.city)).toEqual(["berkeley"]);
  expect(portals.sourcesFor("San Mateo County").map((p) => p.city)).toEqual(["san-mateo-county", "san-mateo-county-gis"]);
  expect(portals.sourceName("marin-county")).toBe("marin-county-portal");
  expect(portals.sourceName("oakland")).toBe("oakland");
});

test("ArcGIS category paths show as their top level", async () => {
  expect(catalog.cleanCategory("/Categories/Health Services/Homeless Services")).toBe("Health Services");
  expect(catalog.cleanCategory("Finance")).toBe("Finance");
  expect(catalog.cleanCategory(null)).toBeNull();
});
