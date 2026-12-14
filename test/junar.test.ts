import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parseDetailPage, parseSearchPage } from "@/lib/adapters/junar";
import { getPortal } from "@/lib/portals";
import { metadataFlags } from "@/lib/quality";

const portal = getPortal("palo-alto");
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("Palo Alto Junar portal pages (saved copies)", () => {
  test("search page lists tables and files with title, description, category", () => {
    const items = parseSearchPage(fixture("junar-search.html"), portal.endpoint);
    expect(items.length).toBeGreaterThanOrEqual(8);
    const classes = items.find((i) => i.id === "74129");
    expect(classes).toMatchObject({ kind: "dataviews", title: "2012 Fall Classes and Activities in Palo Alto", category: "Community Services" });
    expect(classes?.description).toBe("List of available classes and activities by facility");
    expect(classes?.url.startsWith("https://data.paloalto.gov/dataviews/74129/")).toBe(true);
  });

  test("dataset page gives metadata, the rows address, and an annual schedule it missed", () => {
    const { meta, guid, revision } = parseDetailPage(fixture("junar-dataview.html"), portal, "dataviews", "251890", "u");
    expect(meta.title).toBe("Business Registry : 2018");
    expect(meta.description).toBe("List of businesses registered in the Palo Alto Business Registry (BRC) between Jan 2018-Dec 2018.");
    expect(guid).toBe("BUSIN-REGIS-2018");
    expect(revision).toBe("264650");
    expect(meta.apiUrl).toBe("https://data.paloalto.gov/rest/datastreams/264650/data.json/");
    expect(meta.statedFrequency).toBe("Annually");
    expect(meta.category).toBe("Government");
    expect(meta.dataUpdatedAt?.slice(0, 10)).toBe("2019-05-07");
    const stale = metadataFlags(meta, Date.parse("2026-12-13")).find((f) => f.kind === "stale");
    expect(stale?.detail).toMatch(/Stated to update Annually/);
  });
});
