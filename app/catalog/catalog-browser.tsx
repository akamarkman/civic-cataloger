"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { BayAreaLogo } from "../bay-logo";

interface Flag {
  kind: string;
  detail: string;
}

interface Item {
  city: string;
  sourceId: string;
  title: string;
  suggestedTitle: string | null;
  summary: string | null;
  cityDescription: string | null;
  cataloged: boolean;
  profiled: boolean;
  flags: Flag[];
  dataUpdatedAt: string | null;
  sourceUrl: string;
  category: string | null;
}

interface Status {
  datasets: number;
  cataloged: number;
  profiled: number;
  flagged: number;
  missingDescription: number;
  flagCounts: Record<string, number>;
  links: number;
}

interface Source {
  source: string;
  label: string;
  platform: string;
  homepage: string;
}

interface City {
  key: string;
  name: string;
  kind: "city" | "county" | "region";
  sources: Source[];
  counts: { datasets: number; cataloged: number };
}

const FLAGS: Record<string, { label: string; meaning: string }> = {
  stale: {
    label: "Out of date",
    meaning: "Not updated for over twice its stated schedule, or for over a year with no schedule.",
  },
  empty: { label: "Empty", meaning: "The data has no rows." },
  broken: { label: "Broken link", meaning: "The city's data address returned an error." },
  gappy: { label: "Missing values", meaning: "At least one column is mostly empty." },
  undocumented: {
    label: "No description",
    meaning: "No description published, or one that only repeats the title.",
  },
  placeholder_name: {
    label: "Placeholder name",
    meaning: "The title looks like a test or placeholder name.",
  },
  duplicate_suspect: {
    label: "Possible duplicate",
    meaning: "Another dataset from the same source has a near-identical title.",
  },
};

const PAGE = 60;
const FEATURED = ["san-francisco", "oakland", "san-jose", "berkeley", "palo-alto", "marin-county"];

/** DataSF descriptions often open with update notices before "A. SUMMARY"; show the summary. */
function cleanDescription(text: string | null): string | null {
  if (!text) return null;
  const m = /A\.\s*SUMMARY\s*\n?([\s\S]*?)(?:\n\s*B\.\s+[A-Z][A-Z ]+|$)/.exec(text);
  const t =
    m && m[1].trim()
      ? m[1]
      : text
          .split(/\n\s*\n/)
          .filter(
            (p, i, all) =>
              !(i < all.length - 1 && /^\s*(\[?note\b|dataset update|update\b|notice\b)/i.test(p)),
          )
          .join(" ");
  return t.replace(/\s+/g, " ").trim() || null;
}

function formatDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shortPlaceName(name: string): string {
  return name.replace(/, CA$/, "");
}

function cleanHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function CatalogBrowser({
  phoneNumber,
  displayPhone,
}: {
  phoneNumber: string;
  displayPhone: string;
}) {
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState("san-francisco");
  const [items, setItems] = useState<Item[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [loadingCity, setLoadingCity] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [record, setRecord] = useState<unknown>(null);
  const [loadingRecord, setLoadingRecord] = useState(false);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const [topic, setTopic] = useState("all");
  const [show, setShow] = useState<"all" | "cataloged" | "flagged">("all");
  const [shown, setShown] = useState(PAGE);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramCity = params.get("city");
    if (paramCity) setCity(paramCity);
  }, []);

  useEffect(() => {
    let live = true;
    setLoadingCity(true);
    const load = async (isInitial: boolean) => {
      try {
        const [all, one] = await Promise.all([
          fetch("/api/status").then((r) => r.json()),
          fetch(`/api/status?city=${encodeURIComponent(city)}`).then((r) => r.json()),
        ]);
        if (!live) return;
        setCities(all.cities ?? []);
        setItems(one.items ?? []);
        setStatus(one.status ?? null);
      } finally {
        if (live && isInitial) setLoadingCity(false);
      }
    };
    void load(true);
    const timer = setInterval(() => void load(false), 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [city]);

  useEffect(() => {
    setSource("all");
    setTopic("all");
    setShow("all");
    setQuery("");
    setOpen(null);
    setShown(PAGE);
  }, [city]);

  useEffect(() => {
    setShown(PAGE);
  }, [query, source, topic, show]);

  useEffect(() => {
    if (!open) {
      setRecord(null);
      setLoadingRecord(false);
      return;
    }
    let live = true;
    setLoadingRecord(true);
    const [c, ...rest] = open.split("/");
    fetch(`/api/record?city=${encodeURIComponent(c)}&id=${encodeURIComponent(rest.join("/"))}`)
      .then((r) => r.json())
      .then((data) => {
        if (live) {
          setRecord(data);
          setLoadingRecord(false);
        }
      })
      .catch(() => {
        if (live) {
          setRecord(null);
          setLoadingRecord(false);
        }
      });
    return () => {
      live = false;
    };
  }, [open]);

  const current = cities.find((c) => c.key === city);
  const currentName = current ? shortPlaceName(current.name) : "San Francisco";
  const labelOf = (s: string) => current?.sources.find((x) => x.source === s)?.label ?? s;

  const totalDatasetsAll = useMemo(
    () => cities.reduce((sum, c) => sum + (c.counts?.datasets ?? 0), 0),
    [cities],
  );

  const sidebarCities = useMemo(() => {
    const featured = FEATURED.map((k) => cities.find((c) => c.key === k)).filter((c): c is City =>
      Boolean(c),
    );
    if (current && !featured.some((c) => c.key === current.key)) {
      return [current, ...featured];
    }
    return featured;
  }, [cities, current]);

  const topics = useMemo(() => {
    const counts = new Map<string, number>();
    for (const i of items) {
      if (i.category) counts.set(i.category, (counts.get(i.category) ?? 0) + 1);
    }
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
        const hay = [i.title, i.suggestedTitle, i.summary, i.cityDescription, i.category]
          .join(" ")
          .toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => Number(b.cataloged) - Number(a.cataloged));
  }, [items, query, source, topic, show]);

  const catalogedCount = status?.cataloged ?? items.filter((i) => i.cataloged).length;
  const flaggedCount = status?.flagged ?? items.filter((i) => i.flags.length > 0).length;
  const smsHref = phoneNumber ? `sms:${phoneNumber}?&body=START` : undefined;

  const showingCount = Math.min(shown, visible.length);
  const countLine = loadingCity
    ? `Loading ${currentName} datasets...`
    : visible.length === items.length
      ? visible.length === 0
        ? "0 official datasets saved yet"
        : `Showing 1–${showingCount} of ${items.length.toLocaleString()} official datasets`
      : visible.length === 0
        ? `0 matching datasets of ${items.length.toLocaleString()}`
        : `Showing 1–${showingCount} of ${visible.length.toLocaleString()} matching datasets (${items.length.toLocaleString()} total)`;

  return (
    <div className="cc-shell">
      {/* ---------- Shared Header ---------- */}
      <header className="cc-header">
        <div className="cc-header-inner">
          <a href="/" className="cc-brand">
            <BayAreaLogo size={38} />
            <div className="cc-brand-title">Civic Cataloger</div>
          </a>

          <nav className="cc-nav" aria-label="Primary">
            <a href="/catalog" className="cc-nav-active" aria-current="page">
              Catalog
            </a>
            <a href="/benchmark">Accuracy</a>
          </nav>

          <div className="cc-header-actions">
            {smsHref && (
              <a href={smsHref} className="cc-header-phone-pill cc-desktop-only">
                Text {displayPhone}
              </a>
            )}
            <div className="cc-mobile-inline-nav">
              <a href="/">Home</a>
              <a href="/benchmark">Accuracy</a>
            </div>
          </div>
        </div>
      </header>

      {/* ---------- Top Search Hero Band ---------- */}
      <section className="cat-hero-band">
        <div className="cat-hero-inner">
          <div className="cat-hero-top">
            <div>
              <h1 className="cat-h1">Bay Area Public Data Catalog</h1>
              <p className="cat-sub">
                {(totalDatasetsAll || 10722).toLocaleString()} official datasets across{" "}
                {cities.length || 34} Bay Area cities and counties.
              </p>
            </div>
            <button
              type="button"
              className="cat-mcp-toggle"
              aria-expanded={mcpOpen}
              onClick={() => setMcpOpen((v) => !v)}
            >
              <span>Connect AI Assistant (MCP)</span>
              <span className="cat-caret" aria-hidden="true">
                {mcpOpen ? "▴" : "▾"}
              </span>
            </button>
          </div>

          {mcpOpen && <ConnectDrawer />}

          <form
            className="cat-search-bar"
            onSubmit={(e) => {
              e.preventDefault();
              resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <span className="cat-search-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="10" cy="10" r="6.5" />
                <path d="M15 15l4.5 4.5" />
              </svg>
            </span>
            <input
              className="cat-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${currentName} datasets — potholes, 311, crime, paving, budgets...`}
              aria-label={`Search ${currentName} datasets`}
            />
            {query && (
              <button
                type="button"
                className="cat-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                ×
              </button>
            )}
            <button type="submit" className="cc-btn-accent cat-search-btn">
              Search
            </button>
          </form>
        </div>
      </section>

      {/* ---------- Two-Column Interactive Directory ---------- */}
      <main className="cat-main">
        <div className="cat-layout">
          {/* Left Sidebar (Desktop) / Compact Bar (Mobile) */}
          <aside className="cat-sidebar" aria-label="Filter by city and topic">
            <div className="cat-sidebar-section">
              <div className="cat-sidebar-label">Bay Area Places</div>
              <ul className="cat-city-list">
                {sidebarCities.map((c) => {
                  const active = c.key === city;
                  return (
                    <li key={c.key}>
                      <button
                        type="button"
                        className={active ? "cat-city-btn active" : "cat-city-btn"}
                        aria-current={active ? "true" : undefined}
                        onClick={() => setCity(c.key)}
                      >
                        <span className="cat-city-name">{shortPlaceName(c.name)}</span>
                        <span className="cat-city-meta">
                          <span>{c.counts.datasets.toLocaleString()}</span>
                          {active && <span aria-hidden="true">›</span>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <select
                className="cat-select cat-all-places"
                aria-label="Pick any of the 34 Bay Area places"
                value={FEATURED.includes(city) ? "" : city}
                onChange={(e) => e.target.value && setCity(e.target.value)}
              >
                <option value="">
                  {cities.length ? `All ${cities.length} Bay Area places...` : "Loading places..."}
                </option>
                {(["city", "county", "region"] as const).map((kind) => (
                  <optgroup
                    key={kind}
                    label={kind === "city" ? "Cities" : kind === "county" ? "Counties" : "Region"}
                  >
                    {cities
                      .filter((c) => c.kind === kind)
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          {shortPlaceName(c.name)} ({c.counts.datasets.toLocaleString()})
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {topics.length > 0 && (
              <div className="cat-sidebar-section cat-topics-section">
                <div className="cat-sidebar-label">Topics</div>
                <ul className="cat-topic-list cc-desktop-only-block">
                  <li>
                    <button
                      type="button"
                      className={topic === "all" ? "cat-topic-btn active" : "cat-topic-btn"}
                      onClick={() => setTopic("all")}
                    >
                      All topics
                    </button>
                  </li>
                  {topics.slice(0, 10).map(([t, n]) => (
                    <li key={t}>
                      <button
                        type="button"
                        className={topic === t ? "cat-topic-btn active" : "cat-topic-btn"}
                        onClick={() => setTopic(t)}
                      >
                        <span>{t}</span>
                        <span className="cat-topic-count">{n}</span>
                      </button>
                    </li>
                  ))}
                </ul>

                <select
                  className="cat-select cc-mobile-only-block"
                  aria-label="Filter by topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                >
                  <option value="all">All topics</option>
                  {topics.map(([t, n]) => (
                    <option key={t} value={t}>
                      {t} ({n})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </aside>

          {/* Right Panel: Selected City's Datasets */}
          <section className="cat-panel" ref={resultsRef} aria-live="polite">
            <div className="cat-panel-head">
              <div>
                <h2 className="cat-city-heading">{currentName}</h2>
                <p className="cat-count-line">{countLine}</p>
              </div>
              {current && current.sources.length > 0 && (
                <div className="cat-portal-links">
                  {current.sources.map((s) => (
                    <a
                      key={s.source}
                      href={s.homepage}
                      target="_blank"
                      rel="noreferrer"
                      className="cat-portal-link"
                    >
                      {cleanHostname(s.homepage)} ↗
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="cat-filters-row">
              <div className="cat-filter-pills" role="group" aria-label="Filter datasets">
                <button
                  type="button"
                  className={show === "all" ? "cat-pill active" : "cat-pill"}
                  onClick={() => setShow("all")}
                >
                  All ({items.length.toLocaleString()})
                </button>
                <button
                  type="button"
                  className={show === "cataloged" ? "cat-pill active" : "cat-pill"}
                  onClick={() => setShow("cataloged")}
                >
                  With plain-English guide ({catalogedCount.toLocaleString()})
                </button>
                <button
                  type="button"
                  className={show === "flagged" ? "cat-pill active" : "cat-pill"}
                  onClick={() => setShow("flagged")}
                >
                  With quality notes ({flaggedCount.toLocaleString()})
                </button>
                {current && current.sources.length > 1 && (
                  <>
                    <span className="cat-filter-sep" aria-hidden="true" />
                    {[{ source: "all", label: "All sources" }, ...current.sources].map((s) => (
                      <button
                        key={s.source}
                        type="button"
                        className={source === s.source ? "cat-pill active" : "cat-pill"}
                        onClick={() => setSource(s.source)}
                      >
                        {s.label}
                      </button>
                    ))}
                  </>
                )}
              </div>

              <button
                type="button"
                className="cat-notes-toggle"
                aria-expanded={notesOpen}
                onClick={() => setNotesOpen((v) => !v)}
              >
                What quality notes mean {notesOpen ? "▴" : "▾"}
              </button>
            </div>

            {notesOpen && (
              <div className="cat-notes-legend">
                <ul>
                  {Object.entries(FLAGS).map(([k, f]) => (
                    <li key={k}>
                      <span className="cat-badge-amber">{f.label}</span> {f.meaning}
                    </li>
                  ))}
                </ul>
                <p>
                  Quality notes are measured automatically from each city&apos;s listing and rows, not guessed by AI.
                </p>
              </div>
            )}

            {!loadingCity && items.length === 0 && (
              <div className="cat-empty">
                Nothing has been collected for {currentName} yet. You can still ask about it on the{" "}
                <a href="/">home page</a>.
              </div>
            )}

            {!loadingCity && items.length > 0 && visible.length === 0 && (
              <div className="cat-empty">
                No {currentName} datasets match that filter.{" "}
                <button
                  type="button"
                  className="cat-inline-reset"
                  onClick={() => {
                    setQuery("");
                    setTopic("all");
                    setShow("all");
                    setSource("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}

            <ul className="cat-list">
              {visible.slice(0, shown).map((i) => {
                const key = `${i.city}/${i.sourceId}`;
                const isOpen = open === key;
                const displayTitle = i.suggestedTitle ?? i.title;
                const description = i.summary ?? cleanDescription(i.cityDescription);
                const updated = formatDate(i.dataUpdatedAt);
                const askQuestion = `What does ${currentName}'s "${displayTitle}" dataset show?`;
                const askHref = `/?q=${encodeURIComponent(askQuestion)}`;

                return (
                  <li key={key} className={isOpen ? "cat-row open" : "cat-row"}>
                    <button
                      type="button"
                      className="cat-row-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpen(isOpen ? null : key)}
                    >
                      <div className="cat-row-main">
                        <div className="cat-row-title-line">
                          <span className="cat-row-title">{displayTitle}</span>
                          {i.cataloged && (
                            <span className="cat-badge-green">Plain-English guide</span>
                          )}
                          {!isOpen &&
                            i.flags.slice(0, 2).map((f, idx) => (
                              <span
                                key={idx}
                                className="cat-badge-amber"
                                title={f.detail || FLAGS[f.kind]?.meaning}
                              >
                                {FLAGS[f.kind]?.label ?? f.kind}
                              </span>
                            ))}
                        </div>
                        <div className="cat-row-sub">
                          {i.category && <span>{i.category}</span>}
                          {i.category && updated && <span aria-hidden="true">&middot;</span>}
                          {updated && <span>Updated {updated}</span>}
                          {current && current.sources.length > 1 && (
                            <>
                              {(i.category || updated) && <span aria-hidden="true">&middot;</span>}
                              <span>{labelOf(i.city)}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="cat-row-chevron" aria-hidden="true">
                        {isOpen ? "ˆ" : "›"}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="cat-row-body">
                        <p className="cat-row-desc">
                          {description ?? "No description published by the city for this dataset."}
                        </p>

                        {i.suggestedTitle && i.suggestedTitle !== i.title && (
                          <p className="cat-row-orig">
                            Published by the city as <code>{i.title}</code>
                          </p>
                        )}

                        {i.flags.length > 0 && (
                          <div className="cat-row-flags">
                            {i.flags.map((f, idx) => (
                              <span
                                key={idx}
                                className="cat-badge-amber"
                                title={f.detail || FLAGS[f.kind]?.meaning}
                              >
                                {FLAGS[f.kind]?.label ?? f.kind}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="cat-row-actions">
                          <a href={askHref} className="cat-ask-btn">
                            Ask a question about this
                          </a>
                          <a
                            href={i.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="cat-source-link"
                          >
                            Open on {currentName}&apos;s site ↗
                          </a>
                        </div>

                        <details className="cat-raw-details">
                          <summary>Inspect raw catalog record</summary>
                          {loadingRecord ? (
                            <p className="cat-raw-loading">Loading full record...</p>
                          ) : record ? (
                            <pre className="cat-raw-pre">{JSON.stringify(record, null, 2)}</pre>
                          ) : (
                            <p className="cat-raw-loading">Record unavailable.</p>
                          )}
                        </details>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {visible.length > shown && (
              <div className="cat-more-wrap">
                <button
                  type="button"
                  className="cat-more-btn"
                  onClick={() => setShown((s) => s + PAGE)}
                >
                  Show more {currentName} datasets ({(visible.length - shown).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="cc-slate-footer">
        {cities.length || 34} Bay Area cities &amp; counties &middot;{" "}
        {(totalDatasetsAll || 10722).toLocaleString()} official datasets &middot;{" "}
        <a href="/">Ask by text</a> &middot; <a href="/benchmark">Accuracy test</a>
      </footer>
    </div>
  );
}

function ConnectDrawer() {
  const [origin, setOrigin] = useState("https://civic-cataloger.vercel.app");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const address = `${origin}/api/mcp`;

  return (
    <div className="cat-mcp-drawer">
      <p className="cat-mcp-intro">
        This catalog is also a read-only MCP server: connect an AI assistant below so it can search
        city portals, query live rows, and read the catalog in plain words.
      </p>
      <div className="cat-mcp-url-row">
        <code className="cat-mcp-code">{address}</code>
        <button
          type="button"
          className="cc-btn-outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(address);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              /* clipboard blocked: leave address to copy by hand */
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="cat-mcp-cols">
        <div>
          <h3>Claude (web or desktop)</h3>
          <ol>
            <li>
              Open <strong>Settings</strong>, then <strong>Connectors</strong>.
            </li>
            <li>
              Choose <strong>Add custom connector</strong>.
            </li>
            <li>
              Name it <em>Civic Cataloger</em>, paste the address above, and click <strong>Add</strong>.
            </li>
          </ol>
        </div>
        <div>
          <h3>Claude Code / Other MCP clients</h3>
          <pre className="cat-mcp-pre">{`claude mcp add --transport http civic-cataloger ${address}`}</pre>
          <pre className="cat-mcp-pre">
            {JSON.stringify({ mcpServers: { "civic-cataloger": { type: "http", url: address } } }, null, 2)}
          </pre>
        </div>
      </div>
    </div>
  );
}
