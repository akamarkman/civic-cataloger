import { describe, expect, test } from "vitest";
import { getPortal } from "@/lib/portals";
import { adapterFor } from "@/lib/adapters";
import { completeMeta } from "@/lib/catalog";
import { pageFor, pageSpan } from "@/lib/adapters/junar";

// Measured on data.paloalto.gov: with 10 rows a page, page 1 holds rows 9-17, page 2 rows 19-27, and row 18 is on no page.
test("Palo Alto portal pages and their gaps", () => {
  expect(pageSpan(0, 10)).toEqual([0, 8]);
  expect(pageSpan(1, 10)).toEqual([9, 17]);
  expect(pageSpan(2, 10)).toEqual([19, 27]);
  expect(pageFor(18, 10)).toBeNull();
  expect(pageFor(9, 10)).toBe(1);
  expect(pageFor(198, 100)).toBeNull();
  expect(pageFor(199, 100)).toBe(2);
  for (let i = 0; i < 5000; i++) expect([7, 9, 11, 13].some((size) => pageFor(i, size) !== null)).toBe(true);
});

// Reading past the first rows must continue where the last read stopped, not start over.
describe.skipIf(!process.env.BENCH_LIVE)("live paging", () => {
  test.each([
    ["palo-alto", "dataviews-251235"],
    ["palo-alto-gis", "0eaf7785e0de422fb8a9763d6280c291"],
    ["san-francisco", "tkzw-k3nq"],
  ])("%s %s: offset reads continue the sequence", async (source, id) => {
    const portal = getPortal(source);
    const meta = await completeMeta(source, id);
    const adapter = adapterFor(portal.platform);
    const order = portal.platform === "junar" ? undefined : portal.platform === "arcgis" ? "OBJECTID" : ":id";
    const all = (await adapter.rows(portal, meta, { limit: 250, order })).rows;
    expect(all.length).toBe(250);
    for (const [offset, limit] of [[99, 10], [150, 100], [1, 98]]) {
      const page = (await adapter.rows(portal, meta, { limit, offset, order })).rows;
      expect(page).toEqual(all.slice(offset, offset + limit));
    }
  }, 120000);

  test("a full read of a Palo Alto table returns every row once", async () => {
    const portal = getPortal("palo-alto");
    const meta = await completeMeta("palo-alto", "dataviews-251235");
    const adapter = adapterFor("junar");
    const total = await adapter.count(portal, meta);
    const rows = [];
    for (let offset = 0; offset < (total ?? 0) + 1000; offset += 1000) rows.push(...(await adapter.rows(portal, meta, { limit: 1000, offset })).rows);
    expect(rows.length).toBe(total);
    expect(new Set(rows.map((r) => JSON.stringify(r))).size).toBe(total);
  }, 300000);
});
