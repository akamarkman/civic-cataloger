"use client";

import React, { useEffect, useMemo, useState } from "react";

interface Flag { kind: string; detail: string }
interface Item {
  city: string; sourceId: string; title: string; suggestedTitle: string | null; summary: string | null;
  cityDescription: string | null; cataloged: boolean; profiled: boolean; flags: Flag[];
  dataUpdatedAt: string | null; sourceUrl: string; category: string | null;
}
interface Status { datasets: number; cataloged: number; profiled: number; flagged: number; missingDescription: number; flagCounts: Record<string, number>; links: number }
interface Source { source: string; label: string; platform: string; homepage: string }
interface City { key: string; name: string; kind: "city" | "county" | "region"; sources: Source[]; counts: { datasets: number; cataloged: number } }

const FLAGS: Record<string, { label: string; meaning: string }> = {
  stale: { label: "Out of date", meaning: "Not updated for over twice its stated schedule, or for over a year with no schedule." },
  empty: { label: "Empty", meaning: "The data has no rows." },
  broken: { label: "Broken", meaning: "The city's data address returned an error." },
  gappy: { label: "Missing values", meaning: "At least one column is mostly empty." },
  undocumented: { label: "No description", meaning: "No description, or one that only repeats the title." },
  placeholder_name: { label: "Placeholder name", meaning: "The title looks like a test or placeholder name." },
  duplicate_suspect: { label: "Possible duplicate", meaning: "Another dataset from the same source has a near-identical title." },
};

const EXAMPLES: Record<string, string[]> = {
  "palo-alto": ["Where are road problem reports concentrated in Palo Alto?", "Which Palo Alto streets have the oldest pavement?"],
  "san-francisco": ["Which street tree species are most common in San Francisco?", "What are the most common 311 requests this month?"],
  "san-jose": ["What does San Jose publish about pavement condition?", "What does San Jose publish about its budget?"],
  "oakland": ["What does Oakland publish about crime and police calls?", "Which Oakland datasets cover street paving?"],
};

const PAGE = 60;
const FEATURED = ["palo-alto", "san-francisco", "san-jose", "oakland"];

/** DataSF descriptions often open with update notices before "A. SUMMARY"; show the summary. */
function cleanDescription(text: string | null): string | null {
  if (!text) return null;
  const m = /A\.\s*SUMMARY\s*\n?([\s\S]*?)(?:\n\s*B\.\s+[A-Z][A-Z ]+|$)/.exec(text);
  const t = m && m[1].trim() ? m[1] : text.split(/\n\s*\n/).filter((p, i, all) => !(i < all.length - 1 && /^\s*(\[?note\b|dataset update|update\b|notice\b)/i.test(p))).join(" ");
  return t.replace(/\s+/g, " ").trim() || null;
}

const button = (active: boolean): React.CSSProperties => ({
  padding: "6px 12px", border: "1px solid #333", background: active ? "#333" : "transparent",
  color: active ? "#fff" : "#333", cursor: "pointer", fontFamily: "inherit", fontSize: 14,
});

export default function CatalogPage() {
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState("palo-alto");
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [record, setRecord] = useState<unknown>(null);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [topic, setTopic] = useState("all");
  const [show, setShow] = useState("all");
  const [shown, setShown] = useState(PAGE);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const [all, one] = await Promise.all([fetch("/api/status").then((r) => r.json()), fetch(`/api/status?city=${city}`).then((r) => r.json())]);
      if (!live) return;
      setCities(all.cities ?? []); setItems(one.items ?? []); setStatus(one.status ?? null);
    };
    load();
    const timer = setInterval(load, 5000);
    return () => { live = false; clearInterval(timer); };
  }, [city]);

  useEffect(() => { setSource("all"); setTopic("all"); setShow("all"); setQuery(""); setOpen(null); setShown(PAGE); }, [city]);
  useEffect(() => setShown(PAGE), [query, source, topic, show]);

  useEffect(() => {
    if (!open) return setRecord(null);
    const [c, ...rest] = open.split("/");
    fetch(`/api/record?city=${c}&id=${encodeURIComponent(rest.join("/"))}`).then((r) => r.json()).then(setRecord);
  }, [open, items]);

  const current = cities.find((c) => c.key === city);
  const labelOf = (s: string) => current?.sources.find((x) => x.source === s)?.label ?? s;
  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items) if (i.category) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [items]);

  const visible = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return items
      .filter((i) => source === "all" || i.city === source)
      .filter((i) => topic === "all" || i.category === topic)
      .filter((i) => show === "all" || (show === "cataloged" ? i.cataloged : i.flags.length > 0))
      .filter((i) => {
        if (!words.length) return true;
        const hay = [i.title, i.suggestedTitle, i.summary, i.cityDescription, i.category].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => Number(b.cataloged) - Number(a.cataloged));
  }, [items, query, source, topic, show]);

  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "32px 20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 34, margin: 0 }}>Civic Cataloger</h1>
        <span style={{ fontSize: 15 }}><a href="/">Ask by text</a> &middot; <a href="/benchmark">Benchmark your AI assistant &rarr;</a></span>
      </div>
      <p style={{ marginTop: 6, color: "#444", maxWidth: 720 }}>
        A card catalog for the open data of San Francisco Bay Area cities and counties. They publish thousands of datasets, many with cryptic names and no description.
        Connect an AI assistant below and it can search them all in plain words; when it works out what a dataset contains, it writes that down here for the next person.
      </p>
      <Connect />
      <nav style={{ display: "flex", gap: 8, margin: "20px 0 8px", flexWrap: "wrap", alignItems: "center" }}>
        {FEATURED.map((k) => cities.find((c) => c.key === k)).filter((c): c is City => Boolean(c)).map((c) => (
          <button key={c.key} onClick={() => setCity(c.key)} style={{ ...button(c.key === city), fontSize: 15, padding: "8px 14px" }}>
            {c.name.replace(/, CA$/, "")} <small>({c.counts.datasets})</small>
          </button>
        ))}
        <select value={FEATURED.includes(city) ? "" : city} onChange={(e) => e.target.value && setCity(e.target.value)}
          style={{ padding: "8px 8px", border: "1px solid #333", fontFamily: "inherit", fontSize: 15, background: FEATURED.includes(city) ? "#fff" : "#333", color: FEATURED.includes(city) ? "#333" : "#fff" }}>
          <option value="">{cities.length ? `All ${cities.length} Bay Area places...` : "Loading..."}</option>
          {(["city", "county", "region"] as const).map((kind) => (
            <optgroup key={kind} label={kind === "city" ? "Cities" : kind === "county" ? "Counties" : "Region"}>
              {cities.filter((c) => c.kind === kind).sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
                <option key={c.key} value={c.key}>{c.name.replace(/, CA$/, "")} ({c.counts.datasets.toLocaleString()} saved)</option>
              ))}
            </optgroup>
          ))}
        </select>
      </nav>
      {current && (
        <p style={{ fontSize: 13, color: "#555", margin: "0 0 12px" }}>
          Published through {current.sources.map((s, n) => (
            <span key={s.source}>{n > 0 && (n === current.sources.length - 1 ? " and " : ", ")}<a href={s.homepage} target="_blank" rel="noreferrer">{/^[A-Z][^A-Z]*$/.test(s.label) ? s.label.toLowerCase() : s.label}</a></span>
          ))}.
        </p>
      )}
      {status && (
        <section style={{ display: "flex", gap: 24, flexWrap: "wrap", borderTop: "2px solid #333", borderBottom: "1px solid #333", padding: "12px 0", marginBottom: 14 }}>
          <Stat label="Datasets" value={status.datasets} />
          <Stat label="Described by AI" value={status.cataloged} />
          <Stat label="Checked for quality" value={status.profiled} />
          <Stat label="Missing a description" value={status.missingDescription} />
          <Stat label="Flagged" value={status.flagged} />
          <Stat label="Connections found" value={status.links} />
        </section>
      )}
      {EXAMPLES[city] && (
        <p style={{ fontSize: 14, margin: "0 0 14px" }}>
          <strong>Try asking your assistant:</strong>{" "}
          {EXAMPLES[city].map((q, n) => <span key={q}>{n > 0 && " · "}<em>&quot;{q}&quot;</em></span>)}
        </p>
      )}
      <section style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter these datasets, e.g. trees, salaries, pavement"
          style={{ flex: "1 1 280px", padding: "7px 10px", border: "1px solid #333", fontFamily: "inherit", fontSize: 14, background: "#fff" }} />
        {topics.length > 0 && (
          <select value={topic} onChange={(e) => setTopic(e.target.value)} style={{ padding: "7px 8px", border: "1px solid #333", fontFamily: "inherit", fontSize: 14, background: "#fff" }}>
            <option value="all">All topics</option>
            {topics.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}
          </select>
        )}
      </section>
      <section style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        {[["all", "Everything"], ["cataloged", "Described by AI"], ["flagged", "Flagged"]].map(([k, l]) => (
          <button key={k} onClick={() => setShow(k)} style={button(show === k)}>{l}</button>
        ))}
        {current && current.sources.length > 1 && <span style={{ width: 12 }} />}
        {current && current.sources.length > 1 && [{ source: "all", label: "All sources" }, ...current.sources].map((s) => (
          <button key={s.source} onClick={() => setSource(s.source)} style={button(source === s.source)}>{s.label}</button>
        ))}
      </section>
      <details style={{ fontSize: 13, margin: "8px 0 12px", color: "#444" }}>
        <summary style={{ cursor: "pointer" }}>What the red flags mean</summary>
        <ul style={{ margin: "6px 0" }}>
          {Object.entries(FLAGS).map(([k, f]) => <li key={k}><Chip label={f.label} /> {f.meaning}</li>)}
        </ul>
        <p style={{ margin: 0 }}>Flags are measured by the server from the city&apos;s own listing and data, not guessed by AI.</p>
      </details>
      <p style={{ fontSize: 13, color: "#555", margin: "0 0 4px" }}>
        {visible.length === items.length ? `${items.length} ${items.length === 1 ? "dataset" : "datasets"}` : `${visible.length} of ${items.length} datasets`}. Click one to see its full record.
      </p>
      {items.length === 0 && status && <p>Nothing has been collected for this place yet. An assistant can still search its portal live.</p>}
      {items.length > 0 && visible.length === 0 && <p>No datasets match. Try a broader word, or clear the filters.</p>}
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {visible.slice(0, shown).map((i) => {
          const key = `${i.city}/${i.sourceId}`;
          const description = i.summary ?? cleanDescription(i.cityDescription);
          return (
            <li key={key} style={{ borderBottom: "1px dotted #999", padding: "10px 0" }}>
              <div onClick={() => setOpen(open === key ? null : key)} style={{ cursor: "pointer" }}>
                <strong>{i.suggestedTitle ?? i.title}</strong>
                {i.suggestedTitle && i.suggestedTitle !== i.title && <span style={{ color: "#777" }}> &nbsp;published as <code>{i.title}</code></span>}
                {i.cataloged && <span style={{ marginLeft: 8, fontSize: 12, background: "#2d6a4f", color: "#fff", padding: "1px 6px" }}>described by AI</span>}
                <div style={{ marginTop: 4, fontSize: 14, color: "#444" }}>
                  {description ? (description.length > 240 ? `${description.slice(0, 240)}...` : description) : <em>No description.</em>}
                </div>
                <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: "#666" }}>
                  {i.category && <span>{i.category}</span>}
                  {current && current.sources.length > 1 && <span>{i.category && "· "}{labelOf(i.city)}</span>}
                  {i.flags.map((f, n) => <Chip key={n} label={FLAGS[f.kind]?.label ?? f.kind} title={f.detail} />)}
                </div>
              </div>
              {open === key && (
                <div style={{ marginTop: 8, fontSize: 13 }}>
                  <a href={i.sourceUrl} target="_blank" rel="noreferrer">Open on the city portal</a>
                  {record ? <pre style={{ whiteSpace: "pre-wrap", background: "#fff", padding: 12, border: "1px solid #ccc", maxHeight: 420, overflow: "auto" }}>{JSON.stringify(record, null, 2)}</pre> : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {visible.length > shown && (
        <button onClick={() => setShown(shown + PAGE)} style={{ ...button(false), marginTop: 14 }}>Show more ({visible.length - shown} left)</button>
      )}
    </main>
  );
}

function Chip({ label, title }: { label: string; title?: string }) {
  return <span title={title} style={{ fontSize: 12, border: "1px solid #a33", color: "#a33", padding: "0 6px" }}>{label}</span>;
}

function Connect() {
  const [origin, setOrigin] = useState("https://civic-cataloger.vercel.app");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const address = `${origin}/api/mcp`;
  const code: React.CSSProperties = { background: "#fff", border: "1px solid #ccc", padding: "2px 6px", fontSize: 13 };
  const block: React.CSSProperties = { background: "#fff", border: "1px solid #ccc", padding: 10, fontSize: 13, whiteSpace: "pre-wrap", overflowX: "auto" };
  return (
    <details style={{ border: "1px solid #333", padding: "10px 14px", margin: "20px 0", background: "#fbf9f2" }}>
      <summary style={{ cursor: "pointer", fontWeight: "bold" }}>Connect your AI assistant to this catalog</summary>
      <p style={{ fontSize: 14 }}>
        This catalog is also an MCP server: an AI assistant can search the cities&apos; open data, read rows, and read the catalog through it.
        The address below is read-only; it can look things up but cannot change the catalog.
      </p>
      <p style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <code style={{ ...code, fontSize: 15 }}>{address}</code>
        <button onClick={async () => { try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked: leave the address to copy by hand */ } }}
          style={{ padding: "3px 10px", border: "1px solid #333", background: "transparent", cursor: "pointer", fontFamily: "inherit" }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </p>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Claude (web or desktop app)</h3>
      <ol style={{ fontSize: 14, marginTop: 0 }}>
        <li>Open <strong>Settings</strong>, then <strong>Connectors</strong>.</li>
        <li>Choose <strong>Add custom connector</strong>.</li>
        <li>Name it <em>Civic Cataloger</em>, paste the address above, and choose <strong>Add</strong>. No sign-in is needed.</li>
        <li>In a new chat, turn the connector on from the tools menu, then ask, for example: <em>&quot;What can I ask about Palo Alto&apos;s open data?&quot;</em></li>
      </ol>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Claude Code</h3>
      <pre style={block}>{`claude mcp add --transport http civic-cataloger ${address}`}</pre>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Other MCP clients</h3>
      <p style={{ fontSize: 14, marginTop: 0 }}>Use the Streamable HTTP transport with the address above. For clients configured with JSON:</p>
      <pre style={block}>{JSON.stringify({ mcpServers: { "civic-cataloger": { type: "http", url: address } } }, null, 2)}</pre>
      <p style={{ fontSize: 13, color: "#555" }}>
        Ready-made starting prompts: &quot;What can I ask about this city?&quot;, &quot;Answer a question from city data, with sources&quot;, and &quot;Find everything on a topic&quot;. In Claude they appear under the + button once the connector is on.
        Tools: city_overview, search_datasets, get_dataset, query_dataset, list_catalog, catalog_status, list_portals, get_raw_record, export_catalog (Markdown, DCAT-US, MARC21).
      </p>
    </details>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div style={{ fontSize: 26 }}>{value}</div>
      <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 1, color: "#555" }}>{label}</div>
    </div>
  );
}
