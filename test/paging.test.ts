import { describe, expect, test } from "vitest";
import { getPortal } from "@/lib/portals";
import { adapterFor } from "@/lib/adapters";
import { completeMeta } from "@/lib/catalog";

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
});
