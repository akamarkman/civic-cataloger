import type { CatalogRecord } from "./catalog";
import { getPortal } from "./portals";

function md(text: string | null | undefined): string {
  return (text ?? "").replace(/\r/g, "").trim();
}

/** One wiki page per dataset, sections split by where each fact came from. */
export function toMarkdown(record: CatalogRecord): string {
  const m = record.fromCity;
  const ai = record.aiInferred;
  const p = record.measured.profile;
  const lines: string[] = [];
  lines.push(`# ${ai?.suggested_title ?? m.title}`, "");
  if (ai?.suggested_title && ai.suggested_title !== m.title) lines.push(`Published by the city as **${m.title}**.`, "");
  lines.push(`City: ${getPortal(record.city).name} | Platform: ${m.platform} | ID: \`${m.sourceId}\``, `Source: ${m.sourceUrl}`, "");
  if (ai?.summary) lines.push("## Summary (written by AI)", "", md(ai.summary), `\n_Confidence: ${ai.confidence ?? "not stated"}. ${md(ai.evidence)}_`, "");
  lines.push("## From the city", "", m.description ? md(m.description) : "_The city published no description._", "");
  const facts: [string, string | null][] = [
    ["Publisher", m.publisher],
    ["Category", m.category],
    ["Tags", m.tags.length ? m.tags.join(", ") : null],
    ["License", m.license],
    ["Stated update frequency", m.statedFrequency],
    ["Data last updated", m.dataUpdatedAt],
    ["Created", m.createdAt],
  ];
  for (const [label, value] of facts) if (value) lines.push(`- ${label}: ${value}`);
  lines.push("");
  lines.push("## Measured", "");
  if (p) {
    lines.push(`- Rows: ${p.rowCount ?? "unknown"} (sampled ${p.sampleSize})`);
    if (p.dateRange) lines.push(`- Dates in \`${p.dateRange.field}\`: ${p.dateRange.min ?? "?"} to ${p.dateRange.max ?? "?"} (${p.dateRange.source})`);
    if (p.error) lines.push(`- Could not read rows: ${p.error}`);
  } else {
    lines.push("- Not profiled yet.");
  }
  if (record.measured.flags.length) {
    lines.push("", "Quality flags:");
    for (const f of record.measured.flags) lines.push(`- **${f.kind}**: ${f.detail}`);
  }
  lines.push("");
  const defs = new Map((ai?.column_definitions ?? []).map((d) => [d.field, d]));
  if (m.columns.length) {
    lines.push("## Columns", "", "| Field | Type | City's description | AI definition | Empty in sample |", "|---|---|---|---|---|");
    for (const c of m.columns) {
      const d = defs.get(c.field);
      const nul = p?.columns.find((pc) => pc.field === c.field)?.nullRate;
      const def = d ? `${d.definition}${d.units ? ` (${d.units})` : ""} _[${d.confidence}]_` : "";
      const cell = (s: string | null | undefined) => (s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
      lines.push(`| \`${c.field}\` | ${c.type} | ${cell(c.description)} | ${cell(def)} | ${nul === undefined ? "" : `${Math.round(nul * 100)}%`} |`);
    }
    lines.push("");
  }
  if (ai?.subjects?.length) lines.push("## Subjects (AI)", "", ...ai.subjects.map((s) => `- ${s}`), "");
  if (ai?.temporal_coverage) {
    const t = ai.temporal_coverage;
    lines.push("## Coverage (AI)", "", `- Time: ${t.start ?? "?"} to ${t.end ?? "?"}${t.note ? `. ${t.note}` : ""}`);
    if (ai.spatial_coverage) lines.push(`- Place: ${ai.spatial_coverage}`);
    lines.push("");
  }
  if (ai?.quality_notes?.length) lines.push("## Quality notes (AI)", "", ...ai.quality_notes.map((s) => `- ${s}`), "");
  if (record.links.length) {
    lines.push("## Connected datasets", "");
    for (const l of record.links) lines.push(`- ${l.title ?? l.sourceId} (${l.city}, \`${l.sourceId}\`), joined on ${l.joinKey}${l.note ? `: ${l.note}` : ""}`);
    lines.push("");
  }
  return lines.join("\n");
}

/** DCAT-US 1.1, the schema US open-data portals and data.gov use. */
export function toDcat(records: CatalogRecord[]) {
  return {
    "@context": "https://project-open-data.cio.gov/v1.1/schema/catalog.jsonld",
    "@type": "dcat:Catalog",
    conformsTo: "https://project-open-data.cio.gov/v1.1/schema",
    dataset: records.map((r) => {
      const m = r.fromCity;
      const ai = r.aiInferred;
      const t = ai?.temporal_coverage;
      return {
        "@type": "dcat:Dataset",
        identifier: `${r.city}:${m.sourceId}`,
        title: m.title,
        description: m.description ?? ai?.summary ?? "",
        keyword: [...new Set([...m.tags, ...(ai?.subjects ?? [])])],
        modified: m.dataUpdatedAt ?? m.metadataUpdatedAt ?? undefined,
        publisher: { "@type": "org:Organization", name: m.publisher ?? getPortal(r.city).name },
        accessLevel: "public",
        landingPage: m.sourceUrl,
        license: m.license ?? undefined,
        theme: m.category ? [m.category] : undefined,
        accrualPeriodicity: m.statedFrequency ?? undefined,
        temporal: t?.start && t?.end ? `${t.start}/${t.end}` : undefined,
        spatial: ai?.spatial_coverage ?? getPortal(r.city).name,
        distribution: m.apiUrl ? [{ "@type": "dcat:Distribution", accessURL: m.apiUrl, format: "API" }] : [],
        "civic:aiInferred": ai ?? undefined,
        "civic:qualityFlags": r.measured.flags,
      };
    }),
  };
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function datafield(tag: string, ind1: string, ind2: string, subfields: [string, string | null | undefined][]): string {
  const subs = subfields.filter(([, v]) => v).map(([code, v]) => `    <subfield code="${code}">${esc(String(v))}</subfield>`);
  if (!subs.length) return "";
  return `  <datafield tag="${tag}" ind1="${ind1}" ind2="${ind2}">\n${subs.join("\n")}\n  </datafield>`;
}

function controlfield(tag: string, value: string): string {
  return `  <controlfield tag="${tag}">${esc(value)}</controlfield>`;
}

/**
 * MARC21 bibliographic record (MARCXML) for a dataset, as a computer file. City-supplied
 * facts are transcribed; AI-written ones are labelled as such in the record itself.
 */
export function toMarcXml(record: CatalogRecord, now = new Date()): string {
  const m = record.fromCity;
  const ai = record.aiInferred;
  const portal = getPortal(record.city);
  const stamp = now.toISOString().replace(/[-:T]/g, "").slice(0, 14) + ".0";
  const entered = now.toISOString().slice(2, 10).replace(/-/g, "");
  const startYear = (m.createdAt ?? "").slice(0, 4).padEnd(4, "u");
  // 008 for computer files: continuing resource, online, numeric data, local government.
  const f008 = [
    entered, // 00-05 date entered
    "c", // 06 continuing resource, currently published
    startYear, // 07-10
    "9999", // 11-14
    "cau", // 15-17 California
    "    ", // 18-21 undefined
    " ", // 22 audience
    "o", // 23 online
    "  ", // 24-25 undefined
    "a", // 26 numeric data
    " ", // 27 undefined
    "l", // 28 local government publication
    "      ", // 29-34 undefined
    "eng", // 35-37 language
    " ", // 38 not modified
    "d", // 39 other cataloging source
  ].join("");
  const fields: string[] = [
    // Leader: n new, m computer file, m monograph, encoding level 5 (preliminary).
    `  <leader>00000nmm a22000005i 4500</leader>`,
    controlfield("001", `${record.city}:${m.sourceId}`),
    controlfield("005", stamp),
    controlfield("008", f008.padEnd(40, " ").slice(0, 40)),
    datafield("040", " ", " ", [["a", "Civic Cataloger"], ["b", "eng"], ["e", "rda"]]),
    datafield("245", "0", "0", [["a", m.title], ["h", "[electronic resource]"]]),
    ai?.suggested_title && ai.suggested_title !== m.title
      ? datafield("246", "3", " ", [["i", "AI-suggested title:"], ["a", ai.suggested_title]])
      : "",
    datafield("264", " ", "1", [["a", portal.name], ["b", m.publisher ?? portal.name], ["c", m.createdAt?.slice(0, 4)]]),
    datafield("256", " ", " ", [["a", "Numeric data"]]),
    datafield("336", " ", " ", [["a", "computer dataset"], ["b", "cod"], ["2", "rdacontent"]]),
    datafield("337", " ", " ", [["a", "computer"], ["b", "c"], ["2", "rdamedia"]]),
    datafield("338", " ", " ", [["a", "online resource"], ["b", "cr"], ["2", "rdacarrier"]]),
    m.statedFrequency ? datafield("310", " ", " ", [["a", m.statedFrequency]]) : "",
    ...record.measured.flags.map((f) => datafield("500", " ", " ", [["a", `Data quality (measured): ${f.kind.replace("_", " ")}. ${f.detail}`]])),
    ...(ai?.quality_notes ?? []).map((n) => datafield("500", " ", " ", [["a", `Data quality (AI-inferred): ${n}`]])),
    ai?.temporal_coverage
      ? datafield("500", " ", " ", [["a", `Temporal coverage (AI-inferred): ${ai.temporal_coverage.start ?? "?"} to ${ai.temporal_coverage.end ?? "?"}${ai.temporal_coverage.note ? `. ${ai.temporal_coverage.note}` : ""}`]])
      : "",
    m.description ? datafield("520", " ", " ", [["a", m.description.slice(0, 2000)], ["c", m.publisher ?? portal.name]]) : "",
    ai?.summary ? datafield("520", " ", " ", [["a", ai.summary], ["c", `Civic Cataloger (AI-inferred, confidence ${ai.confidence ?? "unstated"})`]]) : "",
    datafield("538", " ", " ", [["a", `Mode of access: World Wide Web. Platform: ${m.platform}.`]]),
    m.license ? datafield("540", " ", " ", [["a", m.license]]) : "",
    datafield("588", "0", " ", [
      ["a", `Description based on city portal metadata, harvested ${record.harvestedAt.slice(0, 10)}. Summary, subjects, and coverage notes are AI-inferred and have not been verified by a cataloger.`],
    ]),
    // Second indicator 4: subject terms are not verified against a controlled vocabulary.
    ...(ai?.subjects ?? []).map((s) => datafield("650", " ", "4", [["a", s]])),
    datafield("651", " ", "0", [["a", portal.placeName]]),
    ...m.tags.map((t) => datafield("653", " ", " ", [["a", t]])),
    datafield("710", "2", " ", [["a", m.publisher ?? portal.name], ["4", "pbl"]]),
    datafield("856", "4", "0", [["u", m.sourceUrl], ["z", "Dataset page on the city portal"]]),
    m.apiUrl ? datafield("856", "4", "0", [["u", m.apiUrl], ["z", "Data API"]]) : "",
  ];
  return `  <record xmlns="http://www.loc.gov/MARC21/slim">\n${fields.filter(Boolean).join("\n")}\n  </record>`;
}

export function toMarcCollection(records: CatalogRecord[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<collection xmlns="http://www.loc.gov/MARC21/slim">\n${records.map((r) => toMarcXml(r)).join("\n")}\n</collection>\n`;
}
