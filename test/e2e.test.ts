/**
 * End-to-end check against a running server, through a real MCP client, the way an AI
 * assistant uses it. Run with:
 *   E2E_BASE_URL=http://localhost:3917 E2E_WRITE_SECRET=... npx vitest run test/e2e.test.ts
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";

const base = process.env.E2E_BASE_URL;
const secret = process.env.E2E_WRITE_SECRET;

async function connect(path: string) {
  const client = new Client({ name: "e2e", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}${path}`)));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  const body = result.content[0]?.text ?? "";
  if (result.isError) throw new Error(`${name} failed: ${body}`);
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

describe.skipIf(!base || !secret)("civic cataloger over MCP", () => {
  test("read-only address exposes no write tools and refuses wrong secrets", async () => {
    const ro = await connect("/api/mcp");
    const names = (await ro.listTools()).tools.map((t) => t.name);
    expect(names).toContain("search_datasets");
    expect(names).not.toContain("write_catalog_entry");
    expect(names).not.toContain("harvest_portal");
    const wrong = await fetch(`${base}/api/mcp/not-the-secret-at-all`, { method: "POST" });
    expect(wrong.status).toBe(404);
  });

  test("harvest, profile, catalog, link, search, export", async () => {
    const rw = await connect(`/api/mcp/${secret}`);
    let h = await call(rw, "harvest_portal", { city: "palo-alto-gis", restart: true });
    while (!h.done) h = await call(rw, "harvest_portal", { city: "palo-alto-gis" });
    expect(h.harvested).toBe(h.total);
    console.log("harvest", h);

    const status = await call(rw, "catalog_status", { city: "palo-alto-gis" });
    console.log("status", status);
    expect(status.datasets).toBeGreaterThan(40);
    expect(status.flagCounts.duplicate_suspect).toBeGreaterThanOrEqual(2);

    const found = await call(rw, "search_datasets", { query: "pavement", city: "palo-alto-gis" });
    const ids = found.liveMatches.map((m: { sourceId: string; title: string }) => m);
    console.log("pavement", ids);
    const empty = ids.find((m: { title: string }) => m.title === "PavementSectionData");
    const full = ids.find((m: { title: string }) => m.title === "PavementSection_Data");

    const pEmpty = await call(rw, "profile_dataset", { city: "palo-alto-gis", id: empty.sourceId });
    console.log("empty flags", pEmpty.flags);
    expect(pEmpty.flags.map((f: { kind: string }) => f.kind)).toContain("empty");
    expect(pEmpty.flags.map((f: { kind: string }) => f.kind)).toContain("duplicate_suspect");

    const pFull = await call(rw, "profile_dataset", { city: "palo-alto-gis", id: full.sourceId });
    console.log("full profile", pFull.profile.rowCount, pFull.profile.dateRange, pFull.flags);
    expect(pFull.profile.rowCount).toBeGreaterThan(1000);
    expect(pFull.flags.map((f: { kind: string }) => f.kind)).toContain("stale");

    await call(rw, "write_catalog_entry", {
      city: "palo-alto-gis",
      id: full.sourceId,
      suggested_title: "Street Pavement Sections and Construction Details",
      summary: "One row per paved street segment in Palo Alto, from one cross street to the next, with its construction year, surface and base materials, and traffic class.",
      subjects: ["Pavements--California--Palo Alto", "Streets--California--Palo Alto"],
      column_definitions: [{ field: "STREET", definition: "Street name of the segment", confidence: "high" }],
      confidence: "moderate",
      evidence: "Field aliases and a 500-row sample.",
    });
    await call(rw, "link_datasets", {
      city_a: "palo-alto-gis",
      id_a: full.sourceId,
      city_b: "palo-alto-gis",
      id_b: empty.sourceId,
      join_key: "same schema; the empty one appears to be an abandoned copy",
    });

    const record = await call(rw, "get_dataset", { city: "palo-alto-gis", id: full.sourceId });
    expect(record.aiInferred.provenance).toBe("ai_inferred");
    expect(record.fromCity.title).toBe("PavementSection_Data");
    expect(record.links).toHaveLength(1);

    const ro = await connect("/api/mcp");
    const again = await call(ro, "search_datasets", { query: "construction details", city: "palo-alto-gis" });
    console.log("catalog search", again.catalogMatches);
    expect(again.catalogMatches.map((m: { sourceId: string }) => m.sourceId)).toContain(full.sourceId);

    const marc = await call(ro, "export_catalog", { city: "palo-alto-gis", format: "marc21", ids: [full.sourceId] });
    console.log(marc);
    expect(marc).toContain('<datafield tag="245"');
    expect(marc).toContain("AI-inferred");
    const md = await call(ro, "export_catalog", { city: "palo-alto-gis", format: "markdown", ids: [full.sourceId] });
    expect(md).toContain("# Street Pavement Sections");

    const resources = await ro.listResources();
    expect(resources.resources.map((r) => r.uri)).toContain(`catalog://palo-alto-gis/${full.sourceId}`);
  });

  test("the same tools work for San Francisco and San Jose", async () => {
    const rw = await connect(`/api/mcp/${secret}`);
    for (const city of ["san-francisco", "san-jose"]) {
      const found = await call(rw, "search_datasets", { query: "pavement condition", city, limit: 3 });
      const first = found.liveMatches[0];
      expect(first).toBeTruthy();
      const rows = await call(rw, "query_dataset", { city, id: first.sourceId, limit: 3 });
      console.log(city, first.title, rows.rowCount, rows.requestUrl);
      expect(rows.rowCount).toBeGreaterThan(0);
      const p = await call(rw, "profile_dataset", { city, id: first.sourceId });
      console.log(city, "profile", p.profile.rowCount, p.profile.dateRange, p.flags.map((f: { kind: string }) => f.kind));
    }
  });
});
