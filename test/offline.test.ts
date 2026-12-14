import { describe, expect, test } from "vitest";
import type { CatalogRecord } from "@/lib/catalog";
import { toDcat, toMarcXml, toMarkdown } from "@/lib/export";
import { frequencyDays, isPlaceholderName, metadataFlags, titleKey } from "@/lib/quality";
import type { DatasetMeta } from "@/lib/types";

const NOW = Date.parse("2026-12-13T00:00:00Z");

function meta(overrides: Partial<DatasetMeta> = {}): DatasetMeta {
  return {
    city: "palo-alto", platform: "arcgis", sourceId: "abc", title: "PavementSection_Data",
    description: "Pavement Section Data", tags: ["roads"], category: null, publisher: "Palo Alto, CA",
    license: null, sourceUrl: "https://example.org/item", apiUrl: "https://example.org/FeatureServer/0",
    createdAt: "2019-01-01T00:00:00Z", dataUpdatedAt: "2019-11-15T10:56:14Z", metadataUpdatedAt: null,
    statedFrequency: null, columns: [{ name: "Street", field: "STREET", type: "string", description: null }], complete: true,
    ...overrides,
  };
}

describe("quality flags", () => {
  test("a description that repeats the title counts as undocumented", () => {
    expect(metadataFlags(meta(), NOW).map((f) => f.kind)).toContain("undocumented");
  });
  test("old data with no schedule is stale; fresh daily data is not", () => {
    expect(metadataFlags(meta(), NOW).map((f) => f.kind)).toContain("stale");
    const fresh = meta({ statedFrequency: "Daily", dataUpdatedAt: "2026-12-12T00:00:00Z", description: "A real description of the street pavement data." });
    expect(metadataFlags(fresh, NOW)).toEqual([]);
  });
  test("daily data that stopped updating is stale against its own schedule", () => {
    const f = metadataFlags(meta({ statedFrequency: "Daily", dataUpdatedAt: "2026-11-01T00:00:00Z" }), NOW).find((x) => x.kind === "stale");
    expect(f?.detail).toMatch(/Stated to update Daily/);
  });
  test("frequencies and placeholder names", () => {
    expect(frequencyDays("R/P1W")).toBe(7);
    expect(frequencyDays("Monthly")).toBe(31);
    expect(frequencyDays("irregular")).toBeNull();
    expect(isPlaceholderName("service_0a41fc7f7d69411098d6a2467ec6c2cc")).toBe(true);
    expect(isPlaceholderName("Map1Test111223")).toBe(true);
    expect(isPlaceholderName("TreeData")).toBe(false);
    expect(titleKey("PavementSectionData")).toBe(titleKey("PavementSection_Data"));
  });
});

const record: CatalogRecord = {
  city: "palo-alto", sourceId: "abc", fromCity: meta(),
  measured: { profile: null, flags: [{ kind: "empty", detail: "The dataset has zero rows.", provenance: "measured" }], profiledAt: null },
  aiInferred: { summary: "Street segments & their surfaces.", suggested_title: "Street Pavement Sections", subjects: ["Pavements--California--Palo Alto"], confidence: "moderate", provenance: "ai_inferred", written_at: "2026-12-13T00:00:00Z", revisions: 1 },
  links: [], harvestedAt: "2026-12-13T00:00:00Z",
};

describe("exports", () => {
  test("MARC record: valid fixed fields, city title transcribed, AI content labelled, XML escaped", () => {
    const xml = toMarcXml(record, new Date(NOW));
    expect(xml.match(/<leader>(.*)<\/leader>/)![1]).toHaveLength(24);
    expect(xml.match(/tag="008">(.*)<\/controlfield>/)![1]).toHaveLength(40);
    expect(xml).toContain('<subfield code="a">PavementSection_Data</subfield>');
    expect(xml).toContain("AI-suggested title:");
    expect(xml).toContain("Street segments &amp; their surfaces.");
    expect(xml).toContain('tag="651" ind1=" " ind2="0">\n    <subfield code="a">Palo Alto (Calif.)');
    expect(xml).toContain("Data quality (measured): empty.");
  });
  test("markdown and DCAT keep the city's and the AI's facts apart", () => {
    const md = toMarkdown(record);
    expect(md).toContain("# Street Pavement Sections");
    expect(md).toContain("Published by the city as **PavementSection_Data**");
    const dcat = toDcat([record]);
    expect(dcat.dataset[0].title).toBe("PavementSection_Data");
    expect(dcat.dataset[0]["civic:aiInferred"]?.provenance).toBe("ai_inferred");
  });
});
