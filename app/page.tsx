"use client";

import { useEffect, useState } from "react";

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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div style={{ fontSize: 26 }}>{value}</div>
      <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 1, color: "#555" }}>{label}</div>
    </div>
  );
}
