"use client";

import React, { useEffect, useState } from "react";

interface Flag { kind: string; detail: string }
interface Item {
  sourceId: string; title: string; suggestedTitle: string | null; summary: string | null;
  cityDescription: string | null; cataloged: boolean; profiled: boolean; flags: Flag[];
  dataUpdatedAt: string | null; sourceUrl: string;
}
interface Status { datasets: number; cataloged: number; profiled: number; flagged: number; withoutCityDescription: number; flagCounts: Record<string, number>; links: number }
interface CitySummary { portal: { city: string; name: string; platform: string; homepage: string }; status: Status }

const FLAG_LABEL: Record<string, string> = {
  stale: "Stale", empty: "Empty", broken: "Broken", gappy: "Missing values",
  undocumented: "No description", placeholder_name: "Placeholder name", duplicate_suspect: "Possible duplicate",
};

export default function CatalogPage() {
  const [cities, setCities] = useState<CitySummary[]>([]);
  const [city, setCity] = useState("palo-alto");
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [record, setRecord] = useState<unknown>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const all = await fetch("/api/status").then((r) => r.json());
      const one = await fetch(`/api/status?city=${city}`).then((r) => r.json());
      if (!live) return;
      setCities(all.cities); setItems(one.items); setStatus(one.status);
    };
    load();
    const timer = setInterval(load, 3000);
    return () => { live = false; clearInterval(timer); };
  }, [city]);

  useEffect(() => {
    if (!open) return setRecord(null);
    fetch(`/api/record?city=${city}&id=${encodeURIComponent(open)}`).then((r) => r.json()).then(setRecord);
  }, [open, city, items]);

  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "32px 20px" }}>
      <h1 style={{ fontSize: 34, margin: 0 }}>Civic Cataloger</h1>
      <p style={{ marginTop: 6, color: "#555" }}>A card catalog for city open data, written as AI works through it.</p>
      <Connect />
      <nav style={{ display: "flex", gap: 8, margin: "20px 0" }}>
        {cities.map((c) => (
          <button key={c.portal.city} onClick={() => { setCity(c.portal.city); setOpen(null); }}
            style={{ padding: "8px 14px", border: "1px solid #333", background: c.portal.city === city ? "#333" : "transparent", color: c.portal.city === city ? "#fff" : "#333", cursor: "pointer", fontFamily: "inherit" }}>
            {c.portal.name} <small>({c.portal.platform})</small>
          </button>
        ))}
      </nav>
      {status && (
        <section style={{ display: "flex", gap: 24, flexWrap: "wrap", borderTop: "2px solid #333", borderBottom: "1px solid #333", padding: "12px 0", marginBottom: 16 }}>
          <Stat label="Datasets" value={status.datasets} />
          <Stat label="Cataloged" value={status.cataloged} />
          <Stat label="Checked for quality" value={status.profiled} />
          <Stat label="Flagged" value={status.flagged} />
          <Stat label="No city description" value={status.withoutCityDescription} />
          <Stat label="Connections" value={status.links} />
        </section>
      )}
      {items.length === 0 && <p>Nothing harvested for this city yet.</p>}
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {items.map((i) => (
          <li key={i.sourceId} style={{ borderBottom: "1px dotted #999", padding: "10px 0" }}>
            <div onClick={() => setOpen(open === i.sourceId ? null : i.sourceId)} style={{ cursor: "pointer" }}>
              <strong>{i.suggestedTitle ?? i.title}</strong>
              {i.suggestedTitle && i.suggestedTitle !== i.title && <span style={{ color: "#777" }}> &nbsp;published as <code>{i.title}</code></span>}
              {i.cataloged && <span style={{ marginLeft: 8, fontSize: 12, background: "#2d6a4f", color: "#fff", padding: "1px 6px" }}>cataloged</span>}
              <div style={{ marginTop: 4, fontSize: 14, color: "#444" }}>
                {i.summary ?? i.cityDescription?.slice(0, 220) ?? <em>No description.</em>}
              </div>
              <div style={{ marginTop: 4, display: "flex", gap: 6, flexWrap: "wrap" }}>
                {i.flags.map((f, n) => (
                  <span key={n} title={f.detail} style={{ fontSize: 12, border: "1px solid #a33", color: "#a33", padding: "0 6px" }}>{FLAG_LABEL[f.kind] ?? f.kind}</span>
                ))}
              </div>
            </div>
            {open === i.sourceId && (
              <div style={{ marginTop: 8, fontSize: 13 }}>
                <a href={i.sourceUrl} target="_blank" rel="noreferrer">Open on the city portal</a>
                {record ? <pre style={{ whiteSpace: "pre-wrap", background: "#fff", padding: 12, border: "1px solid #ccc", maxHeight: 420, overflow: "auto" }}>{JSON.stringify(record, null, 2)}</pre> : null}
              </div>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}

function Connect() {
  const [origin, setOrigin] = useState("https://civic-cataloger-xcm.vercel.app");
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
        <button onClick={() => { navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
          style={{ padding: "3px 10px", border: "1px solid #333", background: "transparent", cursor: "pointer", fontFamily: "inherit" }}>
          {copied ? "Copied" : "Copy"}
        </button>
      </p>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Claude (web or desktop app)</h3>
      <ol style={{ fontSize: 14, marginTop: 0 }}>
        <li>Open <strong>Settings</strong>, then <strong>Connectors</strong>.</li>
        <li>Choose <strong>Add custom connector</strong>.</li>
        <li>Name it <em>Civic Cataloger</em>, paste the address above, and choose <strong>Add</strong>. No sign-in is needed.</li>
        <li>In a new chat, turn the connector on from the tools menu, then ask, for example: <em>&quot;What datasets does Palo Alto publish about streets?&quot;</em></li>
      </ol>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Claude Code</h3>
      <pre style={block}>{`claude mcp add --transport http civic-cataloger ${address}`}</pre>
      <h3 style={{ fontSize: 16, marginBottom: 4 }}>Other MCP clients</h3>
      <p style={{ fontSize: 14, marginTop: 0 }}>Use the Streamable HTTP transport with the address above. For clients configured with JSON:</p>
      <pre style={block}>{JSON.stringify({ mcpServers: { "civic-cataloger": { type: "http", url: address } } }, null, 2)}</pre>
      <p style={{ fontSize: 13, color: "#555" }}>
        Tools available: list_portals, search_datasets, get_dataset, get_raw_record, query_dataset, catalog_status, list_catalog, export_catalog (Markdown, DCAT-US, MARC21).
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
