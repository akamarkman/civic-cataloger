"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface Source {
  title: string;
  url: string;
  requestUrl?: string;
  updatedAt?: string | null;
}

interface SubscriptionSuggestion {
  topic: string;
  topicLabel: string;
  suggestedCity: string | null;
}

interface TopicOption {
  id: string;
  label: string;
  regional?: boolean;
}

interface DigestPreview {
  city: string;
  cityName: string;
  topic: string;
  topicLabel: string;
  cadence: "daily" | "weekly";
  live311: boolean;
  headline: string;
  periodLabel: string;
  breakdown: { label: string; count: number }[];
  sourceTitle: string;
  sourceUrl: string;
  dataAsOf: string | null;
  note?: string;
}

interface SubscriptionRecord {
  id: number;
  city: string;
  cityName: string;
  topic: string;
  topicLabel: string;
  cadence: "daily" | "weekly";
  live311: boolean;
}

interface CityOption {
  key: string;
  name: string;
  live311: boolean;
}

interface Exchange {
  question: string;
  reply?: string;
  sources?: Source[];
  error?: string;
  latencyMs?: number | null;
  progress?: string[];
  suggestion?: SubscriptionSuggestion | null;
  suggestionDismissed?: boolean;
  selectedTopic?: string;
  selectedCity?: string;
  selectedCadence?: "daily" | "weekly";
  submittingSub?: boolean;
  subError?: string;
  subscribedId?: number;
  digest?: DigestPreview;
}

interface Turn {
  channel: "linq" | "web";
  question: string;
  reply: string;
  model: string | null;
  latencyMs: number | null;
  tokensPerSec: number | null;
  at: string;
}

interface Badge {
  model: string;
  latencyMs: number;
  tokensPerSec: number | null;
}

interface LiveCardItem {
  meta: string;
  question: string;
  answer: string;
  sourceLabel: string;
  sourceUrl: string;
}

const EXAMPLES = [
  "How many street trees does San Francisco have?",
  "What was the most common Oakland 311 request in Nov 2026?",
  "How many street segments in San Jose are rated Poor?",
];

const FOLLOW_UP_PILLS = [
  { label: "Top Oakland 311 requests", query: "What was the most common Oakland 311 request in Nov 2026?" },
  { label: "San Jose poor-rated streets", query: "How many street segments in San Jose are rated Poor?" },
  { label: "Berkeley 311 cases", query: "How many 311 cases were opened in Berkeley in Nov 2026?" },
];

const FALLBACK_LIVE_CARDS: LiveCardItem[] = [
  {
    meta: "CITY: OAKLAND // BY TEXT",
    question: "Most common 311 request, Nov 2026?",
    answer: "Illegal dumping, 1,578 requests.",
    sourceLabel: "Oakland 311 Service Requests",
    sourceUrl: "https://data.oaklandca.gov/",
  },
  {
    meta: "CITY: SAN JOSE // ON THE WEB",
    question: "Street segments rated Poor?",
    answer: "1,904 segments.",
    sourceLabel: "SJ Pavement Conditions Index",
    sourceUrl: "https://data.sanjoseca.gov/",
  },
  {
    meta: "CITY: SAN FRANCISCO // BY TEXT",
    question: "Sidewalk cleaning 311 cases, Nov 2026?",
    answer: "27,552 cases.",
    sourceLabel: "SF 311 Cases",
    sourceUrl: "https://data.sfgov.org/",
  },
  {
    meta: "CITY: BERKELEY // ON THE WEB",
    question: "311 cases opened in Nov 2026?",
    answer: "1,523 cases.",
    sourceLabel: "Berkeley 311 Cases",
    sourceUrl: "https://data.cityofberkeley.info/",
  },
];

const CITY_DRAWERS: Array<{ label: string; prompt?: string; href?: string }> = [
  { label: "SAN FRANCISCO", prompt: "How many street trees does San Francisco have?" },
  { label: "SAN JOSE", prompt: "How many street segments in San Jose are rated Poor?" },
  { label: "OAKLAND", prompt: "What was the most common Oakland 311 request in Nov 2026?" },
  { label: "BERKELEY", prompt: "How many 311 cases were opened in Berkeley in Nov 2026?" },
  { label: "PALO ALTO", prompt: "How many datasets does Palo Alto have in the catalog?" },
  { label: "REDWOOD CITY", prompt: "What datasets are available for Redwood City?" },
  { label: "RICHMOND", prompt: "What datasets are available for Richmond?" },
  { label: "SAN MATEO", prompt: "What datasets are available for San Mateo County?" },
  { label: "MARIN CO.", prompt: "What datasets are available for Marin County?" },
  { label: "+25 MORE JURISDICTIONS", href: "/catalog" },
];

/** Splits a reply into its text and the trailing "Source: <url>" line the server adds. */
function splitReply(reply: string): { body: string; link: string | null } {
  const m = /\nSource: (\S+)$/.exec(reply);
  return m ? { body: reply.slice(0, m.index), link: m[1] } : { body: reply, link: null };
}

function formatUpdatedDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function shortModelName(model: string | null | undefined): string {
  if (!model) return "DeepSeek";
  const lower = model.toLowerCase();
  if (lower.includes("deepseek")) return "DeepSeek";
  const tail = model.split("/").pop() ?? model;
  return tail.length > 18 ? tail.slice(0, 18) : tail;
}

function makeConversationId(): string {
  return crypto.randomUUID();
}

function getOrCreateConversationId(): string {
  try {
    const saved = sessionStorage.getItem("cc-conversation");
    if (saved) return saved;
    const id = makeConversationId();
    sessionStorage.setItem("cc-conversation", id);
    return id;
  } catch {
    return makeConversationId();
  }
}

function resetConversationId(): string {
  const id = makeConversationId();
  try {
    sessionStorage.setItem("cc-conversation", id);
  } catch {
    /* ignore */
  }
  return id;
}

function inferCityFromText(text: string): string {
  const t = text.toLowerCase();
  if (t.includes("san francisco") || t.includes("sf ")) return "SAN FRANCISCO";
  if (t.includes("san jose")) return "SAN JOSE";
  if (t.includes("oakland")) return "OAKLAND";
  if (t.includes("berkeley")) return "BERKELEY";
  if (t.includes("palo alto")) return "PALO ALTO";
  if (t.includes("fremont")) return "FREMONT";
  if (t.includes("richmond")) return "RICHMOND";
  if (t.includes("redwood")) return "REDWOOD CITY";
  return "BAY AREA";
}

function CardBoxLogo({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      {/* Back wooden rim */}
      <path d="M8 15L12 7H36L40 15H8Z" fill="#7D4F28" stroke="#5A3618" strokeWidth="1.4" />
      {/* Cream index cards sticking up */}
      <rect x="13" y="9" width="22" height="10" rx="1" fill="#FBF6E8" stroke="#C8B99B" strokeWidth="1" />
      <rect x="11.5" y="12" width="25" height="9" rx="1" fill="#F5ECD7" stroke="#C4B392" strokeWidth="1" />
      <line x1="14" y1="15" x2="34" y2="15" stroke="#D79A92" strokeWidth="0.9" />
      <rect x="10" y="15" width="28" height="8" rx="1" fill="#FFFDF7" stroke="#C2B18E" strokeWidth="1" />
      {/* Wooden box front */}
      <rect x="6" y="19" width="36" height="22" rx="2.5" fill="url(#woodFront)" stroke="#68411E" strokeWidth="1.5" />
      <rect x="7.5" y="20.5" width="33" height="19" rx="1.5" stroke="#C89B67" strokeOpacity="0.45" strokeWidth="1" />
      {/* Brass label frame */}
      <rect x="15.5" y="24" width="17" height="9.5" rx="1.2" fill="#F5ECD7" stroke="#CFA55B" strokeWidth="2.2" />
      <line x1="18.5" y1="28.7" x2="29.5" y2="28.7" stroke="#8C7B60" strokeWidth="1.2" />
      {/* Brass half-moon pull */}
      <path d="M20 34.2C20 36.8 28 36.8 28 34.2" stroke="#D4AF66" strokeWidth="2.1" strokeLinecap="round" />
      <defs>
        <linearGradient id="woodFront" x1="24" y1="19" x2="24" y2="41" gradientUnits="userSpaceOnUse">
          <stop stopColor="#BA8856" />
          <stop offset="0.55" stopColor="#996739" />
          <stop offset="1" stopColor="#7C4E26" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function ChatBubbleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M10 2.5C5.58 2.5 2 5.56 2 9.33c0 1.94.95 3.69 2.48 4.93L3.7 17.5l3.55-1.58c.87.24 1.8.37 2.75.37 4.42 0 8-3.06 8-6.96S14.42 2.5 10 2.5z" />
    </svg>
  );
}

export default function AskBox({
  phoneNumber,
  displayPhone,
}: {
  phoneNumber: string;
  displayPhone: string;
}) {
  const [thread, setThread] = useState<Exchange[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [badge, setBadge] = useState<Badge | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [convId, setConvId] = useState<string>("");
  const [cityOptions, setCityOptions] = useState<CityOption[]>([]);
  const [topicOptions, setTopicOptions] = useState<TopicOption[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);

  const endRef = useRef<HTMLDivElement>(null);
  const landingInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = getOrCreateConversationId();
    setConvId(id);
    fetch(`/api/subscriptions?conversation=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        if (Array.isArray(d.cities)) setCityOptions(d.cities);
        if (Array.isArray(d.topics)) setTopicOptions(d.topics);
        if (Array.isArray(d.subscriptions)) setSubscriptions(d.subscriptions);
      })
      .catch(() => {
        /* ignore */
      });
  }, []);

  const loadTurns = useCallback(async () => {
    try {
      const r = await fetch("/api/turns", { cache: "no-store" });
      if (!r.ok) return;
      const b = (await r.json()) as { turns: Turn[] };
      setTurns(b.turns ?? []);
      const timed = (b.turns ?? []).find((t) => t.model && t.latencyMs);
      if (timed) {
        setBadge((cur) =>
          cur ?? {
            model: timed.model!,
            latencyMs: timed.latencyMs!,
            tokensPerSec: timed.tokensPerSec,
          },
        );
      }
    } catch {
      /* keep fallback cards */
    }
  }, []);

  useEffect(() => {
    void loadTurns();
    const timer = setInterval(loadTurns, 15000);
    return () => clearInterval(timer);
  }, [loadTurns]);

  useEffect(() => {
    if (chatOpen) {
      endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [thread, chatOpen]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const activeConv = convId || getOrCreateConversationId();
    if (!convId) setConvId(activeConv);

    setChatOpen(true);
    setMenuOpen(false);
    setBusy(true);
    setDraft("");
    setThread((t) => [...t, { question: q, progress: ["Connecting to open data catalog..."] }]);

    const appendProgress = (label: string) => {
      if (!label) return;
      setThread((t) =>
        t.map((x, i) => {
          if (i !== t.length - 1) return x;
          const prev = x.progress ?? [];
          if (prev[prev.length - 1] === label) return x;
          return { ...x, progress: [...prev, label] };
        }),
      );
    };

    const applyDone = (b: {
      reply?: string;
      sources?: Source[];
      model?: string | null;
      latencyMs?: number | null;
      tokensPerSec?: number | null;
      suggestion?: SubscriptionSuggestion | null;
    }) => {
      setThread((t) =>
        t.map((x, i) =>
          i === t.length - 1
            ? {
                ...x,
                reply: b.reply,
                sources: b.sources,
                latencyMs: b.latencyMs,
                suggestion: b.suggestion ?? null,
                selectedTopic: b.suggestion?.topic ?? "city-digest",
                selectedCity: b.suggestion?.suggestedCity ?? "",
                selectedCadence: "weekly",
              }
            : x,
        ),
      );
      if (b.model && b.latencyMs) {
        setBadge({ model: b.model, latencyMs: b.latencyMs, tokensPerSec: b.tokensPerSec ?? null });
      }
      void loadTurns();
    };

    try {
      const r = await fetch("/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: q, conversation: activeConv, stream: true }),
      });

      const contentType = r.headers.get("content-type") ?? "";
      if (r.ok && contentType.includes("text/event-stream") && r.body) {
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finished = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split("\n\n");
          buffer = chunks.pop() ?? "";
          for (const chunk of chunks) {
            let eventName = "message";
            let dataStr = "";
            for (const line of chunk.split("\n")) {
              if (line.startsWith("event:")) eventName = line.slice(6).trim();
              else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
            }
            if (!dataStr) continue;
            const payload = JSON.parse(dataStr);
            if (eventName === "progress" && typeof payload.label === "string") {
              appendProgress(payload.label);
            } else if (eventName === "done") {
              applyDone(payload);
              finished = true;
            } else if (eventName === "error") {
              throw new Error(payload.error ?? "Lookup failed");
            }
          }
        }
        if (!finished) throw new Error("Connection ended before answer arrived");
      } else {
        const b = await r.json();
        if (!r.ok) throw new Error(b.error ?? `Error ${r.status}`);
        applyDone(b);
      }
    } catch (e) {
      setThread((t) =>
        t.map((x, i) =>
          i === t.length - 1 ? { ...x, error: (e as Error).message } : x,
        ),
      );
      setDraft(q);
    } finally {
      setBusy(false);
      setTimeout(() => chatInputRef.current?.focus(), 50);
    }
  }

  async function subscribeFromCard(index: number) {
    const item = thread[index];
    if (!item?.suggestion || !item.selectedCity || item.submittingSub) return;
    const activeConv = convId || getOrCreateConversationId();
    if (!convId) setConvId(activeConv);

    setThread((t) =>
      t.map((x, i) => (i === index ? { ...x, submittingSub: true, subError: undefined } : x)),
    );
    try {
      const r = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation: activeConv,
          city: item.selectedCity,
          topic: item.selectedTopic ?? item.suggestion.topic,
          cadence: item.selectedCadence ?? "weekly",
        }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? `Error ${r.status}`);
      if (Array.isArray(b.subscriptions)) setSubscriptions(b.subscriptions);
      setThread((t) =>
        t.map((x, i) =>
          i === index
            ? { ...x, submittingSub: false, subscribedId: b.subscription?.id, digest: b.digest }
            : x,
        ),
      );
    } catch (e) {
      setThread((t) =>
        t.map((x, i) =>
          i === index ? { ...x, submittingSub: false, subError: (e as Error).message } : x,
        ),
      );
    }
  }

  async function unsubscribeFromCard(index: number, subId: number) {
    const activeConv = convId || getOrCreateConversationId();
    try {
      const r = await fetch(
        `/api/subscriptions?conversation=${encodeURIComponent(activeConv)}&id=${subId}`,
        { method: "DELETE" },
      );
      const b = await r.json();
      if (r.ok && Array.isArray(b.subscriptions)) setSubscriptions(b.subscriptions);
      setThread((t) =>
        t.map((x, i) =>
          i === index
            ? { ...x, subscribedId: undefined, digest: undefined, suggestionDismissed: true }
            : x,
        ),
      );
    } catch {
      /* ignore */
    }
  }

  function startNewInquiry() {
    setThread([]);
    setDraft("");
    setConvId(resetConversationId());
    setChatOpen(true);
    setTimeout(() => chatInputRef.current?.focus(), 40);
  }

  function goHome() {
    setChatOpen(false);
    setMenuOpen(false);
  }

  function focusSearch() {
    setMenuOpen(false);
    if (chatOpen) {
      chatInputRef.current?.focus();
    } else {
      landingInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      setTimeout(() => landingInputRef.current?.focus(), 200);
    }
  }

  const liveCards: LiveCardItem[] = React.useMemo(() => {
    const mapped: LiveCardItem[] = turns.slice(0, 4).map((t) => {
      const { body, link } = splitReply(t.reply);
      const city = inferCityFromText(`${t.question} ${body}`);
      const channel = t.channel === "linq" ? "BY TEXT" : "ON THE WEB";
      return {
        meta: `CITY: ${city} // ${channel}`,
        question: t.question,
        answer: body.length > 110 ? `${body.slice(0, 107)}...` : body,
        sourceLabel: link ? link.replace(/^https?:\/\//, "").slice(0, 34) : "City open data",
        sourceUrl: link ?? "/catalog",
      };
    });
    const combined = [...mapped];
    for (const fb of FALLBACK_LIVE_CARDS) {
      if (combined.length >= 4) break;
      combined.push(fb);
    }
    return combined.slice(0, 4);
  }, [turns]);

  const stampModel = shortModelName(badge?.model);
  const stampSeconds = badge?.latencyMs ? `${(badge.latencyMs / 1000).toFixed(1)}s` : "2.2s";
  const ctaLabel = phoneNumber ? `Text START to ${displayPhone}` : "Text line opening soon";
  const smsHref = phoneNumber ? `sms:${phoneNumber}?&body=START` : undefined;

  return (
    <div className="cc-shell">
      {/* ---------- Header ---------- */}
      <header className="cc-header">
        <div className="cc-header-inner">
          <button type="button" className="cc-brand" onClick={goHome}>
            <CardBoxLogo size={38} />
            <div>
              <div className="cc-brand-title">CIVIC CATALOGER</div>
              <div className="cc-brand-sub">Bay Area Public Open Data</div>
            </div>
          </button>

          <nav className="cc-nav" aria-label="Primary">
            <button type="button" onClick={goHome}>
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                setChatOpen(false);
                setTimeout(() => {
                  document.getElementById("jurisdictions")?.scrollIntoView({ behavior: "smooth" });
                }, 40);
              }}
            >
              34 Cities &amp; Counties
            </button>
            <a href="/catalog">10,722 Datasets</a>
            <a href="/catalog">The Catalog</a>
            <a href="/benchmark">Benchmark</a>
          </nav>

          <div className="cc-header-actions">
            {chatOpen ? (
              <>
                <button type="button" className="cc-btn-outline cc-mobile-only" onClick={startNewInquiry}>
                  New
                </button>
                {smsHref ? (
                  <a href={smsHref} className="cc-btn-green">
                    <ChatBubbleIcon />
                    <span className="cc-desktop-only">{ctaLabel}</span>
                    <span className="cc-mobile-only">Text START</span>
                  </a>
                ) : (
                  <button type="button" className="cc-btn-green" onClick={goHome}>
                    <span>Home</span>
                  </button>
                )}
                <span className="cc-est-badge cc-desktop-only">EST. 2026</span>
              </>
            ) : (
              <>
                {smsHref ? (
                  <a href={smsHref} className="cc-btn-green cc-desktop-only">
                    <ChatBubbleIcon />
                    <span>{ctaLabel}</span>
                  </a>
                ) : (
                  <button type="button" className="cc-btn-green cc-desktop-only" onClick={focusSearch}>
                    <ChatBubbleIcon />
                    <span>Ask a question</span>
                  </button>
                )}
                <span className="cc-est-badge">EST. 2026</span>
                <button
                  type="button"
                  className="cc-mobile-menu-btn"
                  aria-label="Toggle menu"
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M3 5.5h14M3 10h14M3 14.5h14" strokeLinecap="round" />
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>

        {menuOpen && (
          <div className="cc-mobile-drawer open">
            <button type="button" onClick={goHome}>Home</button>
            <button type="button" onClick={() => { setChatOpen(true); setMenuOpen(false); }}>Web Chat</button>
            <a href="/catalog">Browse 10,722 Datasets</a>
            <a href="/benchmark">Benchmark</a>
            <a href="/api/health">Health</a>
          </div>
        )}
      </header>

      {/* ---------- Active Web Chat View ---------- */}
      {chatOpen ? (
        <>
          <main className="cc-chat-page">
            <section className="cc-chat-ledger" aria-label="Live web chat">
              <div className="cc-chat-ledger-head">
                <div className="cc-chat-ledger-title">
                  LIVE WEB INQUIRY // BAY AREA OPEN DATA
                  {subscriptions.length > 0 && (
                    <span className="cc-sub-count"> · {subscriptions.length} active alert{subscriptions.length === 1 ? "" : "s"}</span>
                  )}
                </div>
                <div className="cc-chat-ledger-right">
                  <span className="cc-stamp cc-desktop-only">
                    {stampModel} on Nebius &middot; {stampSeconds}
                  </span>
                  <button type="button" className="cc-btn-outline cc-desktop-only" onClick={startNewInquiry}>
                    New inquiry
                  </button>
                  <button type="button" className="cc-btn-outline cc-desktop-only" onClick={goHome}>
                    Back
                  </button>
                </div>
              </div>

              <div className="cc-chat-thread" aria-live="polite">
                {thread.length === 0 && (
                  <div className="cc-msg-card">
                    Ask any question about Bay Area city or county public data — street trees, 311 requests, street paving, permits, or budgets. Every answer comes with the city dataset link.
                  </div>
                )}

                {thread.map((x, i) => {
                  const { body, link } = x.reply ? splitReply(x.reply) : { body: "", link: null };
                  const lastSource = x.sources?.[x.sources.length - 1];
                  const sourceTitle = lastSource?.title ?? link;
                  const updatedLabel = formatUpdatedDate(lastSource?.updatedAt);
                  const steps = x.progress ?? ["Looking it up in the city's open data..."];
                  return (
                    <React.Fragment key={i}>
                      <div className="cc-msg-user">{x.question}</div>
                      <div className="cc-msg-card">
                        {x.reply ? (
                          <>
                            <div>{body}</div>
                            {(link || updatedLabel || x.latencyMs) && (
                              <div className="cc-msg-source">
                                {link && (
                                  <>
                                    Source:{" "}
                                    <a href={link} target="_blank" rel="noreferrer">
                                      {sourceTitle} ↗
                                    </a>
                                  </>
                                )}
                                {updatedLabel && (
                                  <span className="cc-msg-updated">
                                    {link ? " · " : ""}
                                    Updated {updatedLabel}
                                  </span>
                                )}
                                {x.latencyMs ? (
                                  <span>
                                    {link || updatedLabel ? " · " : ""}
                                    {(x.latencyMs / 1000).toFixed(1)} s
                                  </span>
                                ) : null}
                              </div>
                            )}
                          </>
                        ) : x.error ? (
                          <div className="cc-msg-error">
                            Could not answer ({x.error}). Your question is back in the box — press Ask to try again.
                          </div>
                        ) : (
                          <ol className="cc-progress-list" aria-label="Lookup progress">
                            {steps.map((label, idx) => {
                              const isCurrent = idx === steps.length - 1;
                              return (
                                <li key={`${idx}-${label}`} className={isCurrent ? "cc-progress-item active" : "cc-progress-item done"}>
                                  <span className="cc-progress-marker" aria-hidden="true">
                                    {isCurrent ? <span className="cc-progress-dot" /> : "✓"}
                                  </span>
                                  <span>{label}</span>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </div>
                      {x.reply && x.suggestion && !x.suggestionDismissed && (
                        <div className="cc-sub-card">
                          {x.digest ? (
                            <>
                              <div className="cc-sub-head">
                                <span className="cc-sub-badge">
                                  SUBSCRIBED &middot; {x.digest.cadence.toUpperCase()}
                                </span>
                                {x.subscribedId && (
                                  <button
                                    type="button"
                                    className="cc-sub-dismiss"
                                    onClick={() => void unsubscribeFromCard(i, x.subscribedId!)}
                                  >
                                    Unsubscribe
                                  </button>
                                )}
                              </div>
                              <div className="cc-sub-digest-headline">{x.digest.headline}</div>
                              <div className="cc-sub-digest-period">{x.digest.periodLabel}</div>
                              {x.digest.breakdown.length > 0 && (
                                <ul className="cc-sub-breakdown">
                                  {x.digest.breakdown.map((b, bi) => (
                                    <li key={bi}>
                                      <span>{b.label}</span>
                                      {x.digest!.live311 && <strong>{b.count.toLocaleString()}</strong>}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {x.digest.note && <div className="cc-sub-note">{x.digest.note}</div>}
                              <div className="cc-msg-source">
                                Source:{" "}
                                <a
                                  href={x.digest.sourceUrl}
                                  target={x.digest.sourceUrl.startsWith("http") ? "_blank" : undefined}
                                  rel="noreferrer"
                                >
                                  {x.digest.sourceTitle} ↗
                                </a>
                                <span> &middot; Saved; text alerts start when the text line opens</span>
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="cc-sub-head">
                                <span className="cc-sub-label">311 &amp; CITY DIGEST ALERT</span>
                                <button
                                  type="button"
                                  className="cc-sub-dismiss"
                                  aria-label="Dismiss alert suggestion"
                                  onClick={() =>
                                    setThread((t) =>
                                      t.map((row, idx) =>
                                        idx === i ? { ...row, suggestionDismissed: true } : row,
                                      ),
                                    )
                                  }
                                >
                                  Dismiss
                                </button>
                              </div>
                              <div className="cc-sub-prompt">
                                Want a daily or weekly alert for{" "}
                                <strong>
                                  {topicOptions.find((to) => to.id === (x.selectedTopic ?? x.suggestion?.topic))?.label ??
                                    x.suggestion.topicLabel}
                                </strong>
                                ? Pick a topic &amp; city:
                              </div>
                              <div className="cc-sub-controls">
                                {topicOptions.length > 0 && (
                                  <select
                                    className="cc-sub-select"
                                    aria-label="Pick an alert topic"
                                    value={x.selectedTopic ?? x.suggestion.topic}
                                    onChange={(e) =>
                                      setThread((t) =>
                                        t.map((row, idx) =>
                                          idx === i ? { ...row, selectedTopic: e.target.value } : row,
                                        ),
                                      )
                                    }
                                  >
                                    <optgroup label="311 & city topics">
                                      {topicOptions
                                        .filter((to) => !to.regional)
                                        .map((to) => (
                                          <option key={to.id} value={to.id}>
                                            {to.label}
                                          </option>
                                        ))}
                                    </optgroup>
                                    <optgroup label="Bay Area hazard alerts (live)">
                                      {topicOptions
                                        .filter((to) => to.regional)
                                        .map((to) => (
                                          <option key={to.id} value={to.id}>
                                            {to.label}
                                          </option>
                                        ))}
                                    </optgroup>
                                  </select>
                                )}

                                <select
                                  className="cc-sub-select"
                                  aria-label="Pick a city for alerts"
                                  value={x.selectedCity ?? ""}
                                  onChange={(e) =>
                                    setThread((t) =>
                                      t.map((row, idx) =>
                                        idx === i ? { ...row, selectedCity: e.target.value } : row,
                                      ),
                                    )
                                  }
                                >
                                  <option value="">Pick a Bay Area city...</option>
                                  <optgroup label="Live 311 alerts">
                                    {cityOptions
                                      .filter((c) => c.live311)
                                      .map((c) => (
                                        <option key={c.key} value={c.key}>
                                          {c.name} (live 311)
                                        </option>
                                      ))}
                                  </optgroup>
                                  <optgroup label="All Bay Area cities (open-data digest)">
                                    {cityOptions
                                      .filter((c) => !c.live311)
                                      .map((c) => (
                                        <option key={c.key} value={c.key}>
                                          {c.name}
                                        </option>
                                      ))}
                                  </optgroup>
                                </select>

                                <div className="cc-cadence-group" role="group" aria-label="Alert frequency">
                                  {(["weekly", "daily"] as const).map((cad) => (
                                    <button
                                      key={cad}
                                      type="button"
                                      className={(x.selectedCadence ?? "weekly") === cad ? "cc-cadence-btn active" : "cc-cadence-btn"}
                                      onClick={() =>
                                        setThread((t) =>
                                          t.map((row, idx) =>
                                            idx === i ? { ...row, selectedCadence: cad } : row,
                                          ),
                                        )
                                      }
                                    >
                                      {cad === "weekly" ? "Weekly" : "Daily"}
                                    </button>
                                  ))}
                                </div>

                                <button
                                  type="button"
                                  className="cc-btn-green"
                                  disabled={!x.selectedCity || x.submittingSub}
                                  onClick={() => void subscribeFromCard(i)}
                                >
                                  {x.submittingSub ? "Loading digest..." : "Subscribe & preview"}
                                </button>
                              </div>
                              {x.subError && <div className="cc-msg-error" style={{ marginTop: 6 }}>{x.subError}</div>}
                            </>
                          )}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
                <div ref={endRef} />
              </div>

              <div className="cc-chat-footer-bar">
                <div className="cc-chat-pills">
                  {FOLLOW_UP_PILLS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      className="cc-chip"
                      disabled={busy}
                      onClick={() => void ask(p.query)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="cc-chat-status-mobile">
                  Answered by {stampModel} on Nebius &middot; {stampSeconds}
                </div>

                <form
                  className="cc-chat-form"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void ask(draft);
                  }}
                >
                  <input
                    ref={chatInputRef}
                    className="cc-input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Ask a follow-up question about any Bay Area city..."
                    maxLength={500}
                    aria-label="Ask a follow-up question"
                  />
                  <button type="submit" className="cc-btn-brass" disabled={busy || !draft.trim()}>
                    {busy ? "..." : "Ask"}
                  </button>
                </form>
              </div>
            </section>
          </main>

          <footer className="cc-wood-strip">
            Serving 34 Bay Area Cities &amp; Counties &middot; 10,722 Cataloged Datasets &middot; Same answers as the text line &middot;{" "}
            <a href="/catalog">Browse catalog</a>
          </footer>
        </>
      ) : (
        /* ---------- Card-Catalog Landing View ---------- */
        <>
          <main className="cc-hero-wrap">
            <div className="cc-hero-left">
              <p className="cc-eyebrow">SUBJECT: BAY AREA OPEN DATA // ACCESSION NO. 10,722</p>
              <h1 className="cc-h1">
                Citywide open data,
                <br />
                one text away.
              </h1>
              <p className="cc-lead">
                Text a question to search 10,722 Bay Area government datasets. Instant, cited answers from 34 cities and counties, formatted in plain English.
              </p>

              <div className="cc-cta-row">
                {smsHref ? (
                  <a href={smsHref} className="cc-btn-green cc-btn-green-lg">
                    <ChatBubbleIcon />
                    <span>{ctaLabel}</span>
                  </a>
                ) : (
                  <button type="button" className="cc-btn-green cc-btn-green-lg" onClick={focusSearch}>
                    <ChatBubbleIcon />
                    <span>Text line opening soon — ask below</span>
                  </button>
                )}

                <div className="cc-stamp">
                  Answered by
                  <br />
                  <strong>{stampModel} on Nebius</strong>
                  <br />
                  in {stampSeconds}
                </div>
              </div>

              <p className="cc-cta-caption">
                No app. No account. Free public service. We never store your phone number.
              </p>

              <section className="cc-index-box" aria-label="Try it here">
                <div className="cc-index-box-top">TRY IT HERE // QUICK TEST QUESTION</div>
                <form
                  className="cc-index-form"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void ask(draft);
                  }}
                >
                  <input
                    ref={landingInputRef}
                    className="cc-input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Type your query here (e.g. 'How many street trees does San Francisco have?')"
                    maxLength={500}
                    aria-label="Type your query here"
                  />
                  <button type="submit" className="cc-btn-brass" disabled={busy || !draft.trim()}>
                    Search Open Data ↵
                  </button>
                </form>
                <div className="cc-example-chips">
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      className="cc-chip"
                      onClick={() => void ask(ex)}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </section>
            </div>

            {/* Realistic iPhone Mockup (Desktop only) */}
            <div className="cc-phone-col" aria-hidden="true">
              <div className="cc-iphone">
                <div className="cc-iphone-screen">
                  <div className="cc-ios-status">
                    <span>9:41</span>
                    <div className="cc-ios-island" />
                    <div className="cc-ios-icons">
                      <svg width="14" height="10" viewBox="0 0 14 10" fill="currentColor">
                        <rect x="0" y="6" width="2.2" height="4" rx="0.6" />
                        <rect x="3.5" y="4.2" width="2.2" height="5.8" rx="0.6" />
                        <rect x="7" y="2.2" width="2.2" height="7.8" rx="0.6" />
                        <rect x="10.5" y="0" width="2.2" height="10" rx="0.6" />
                      </svg>
                      <svg width="18" height="10" viewBox="0 0 20 11" fill="none">
                        <rect x="0.7" y="1" width="15.5" height="9" rx="2.2" stroke="#111" strokeWidth="1.2" />
                        <rect x="2.2" y="2.6" width="12.2" height="5.8" rx="1" fill="#111" />
                        <rect x="17.2" y="3.5" width="1.8" height="4" rx="0.8" fill="#111" />
                      </svg>
                    </div>
                  </div>

                  <div className="cc-ios-nav">
                    <span style={{ color: "#1b88ff", fontSize: 18, fontWeight: 500 }}>‹</span>
                    <div className="cc-ios-contact">
                      <div className="cc-ios-avatar">
                        <CardBoxLogo size={20} />
                      </div>
                      <span className="cc-ios-name">Civic Cataloger</span>
                      <span className="cc-ios-sub">Bay Area Public Data</span>
                    </div>
                    <svg width="18" height="14" viewBox="0 0 20 14" fill="none" stroke="#1b88ff" strokeWidth="1.5">
                      <rect x="1" y="2" width="12" height="10" rx="2" />
                      <path d="M13 5.5L18.5 2.5v9L13 8.5" strokeLinejoin="round" />
                    </svg>
                  </div>

                  <div className="cc-ios-thread">
                    <div className="cc-ios-blue">How many street trees does San Francisco have?</div>
                    <div className="cc-ios-gray">
                      144,734 street trees in San Francisco&apos;s Street Tree Inventory (updated Dec 2026).
                      <span className="cc-ios-source">Source: data.sf.gov/d/tkzw-k3nq</span>
                    </div>
                    <div className="cc-ios-blue">Which species is most common?</div>
                    <div className="cc-ios-gray">
                      London Plane (8,940 trees), followed by New Zealand Christmas Tree (6,975).
                      <span className="cc-ios-source">Source: data.sf.gov/d/tkzw-k3nq</span>
                    </div>
                  </div>

                  <div className="cc-ios-composer">
                    <div className="cc-ios-plus">+</div>
                    <div className="cc-ios-input">iMessage</div>
                  </div>
                </div>
              </div>
            </div>
          </main>

          {/* Desktop Wooden Cabinet */}
          <section className="cc-cabinet" id="jurisdictions" aria-label="Live Inquiry Catalog">
            <div className="cc-cabinet-tab-wrap">
              <div className="cc-cabinet-tab">LIVE INQUIRY CATALOG</div>
            </div>

            <div className="cc-cabinet-inner">
              <div className="cc-cabinet-top-row">
                {/* Left pulled-out wooden card drawer */}
                <div className="cc-side-drawer" aria-hidden="true">
                  <div className="cc-side-cards" />
                  <div className="cc-side-drawer-front">
                    <div className="cc-brass-frame" />
                    <div className="cc-brass-pull" />
                  </div>
                </div>

                {/* 4 Live Index Cards */}
                {liveCards.map((card, idx) => (
                  <div key={idx} className="cc-live-slot">
                    <article className="cc-live-card">
                      <span className="cc-live-stamp">LIVE</span>
                      <div>
                        <div className="cc-live-meta">{card.meta}</div>
                        <button
                          type="button"
                          className="cc-live-q"
                          onClick={() => void ask(card.question)}
                        >
                          Q: {card.question}
                        </button>
                        <div className="cc-live-a">A: {card.answer}</div>
                      </div>
                      <div className="cc-live-src">
                        SOURCE:{" "}
                        <a href={card.sourceUrl} target={card.sourceUrl.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                          {card.sourceLabel}
                        </a>
                      </div>
                    </article>
                  </div>
                ))}

                {/* Right pulled-out wooden card drawer */}
                <div className="cc-side-drawer" aria-hidden="true">
                  <div className="cc-side-cards" />
                  <div className="cc-side-drawer-front">
                    <div className="cc-brass-frame" />
                    <div className="cc-brass-pull" />
                  </div>
                </div>
              </div>

              {/* Single row of 10 brass-plated city drawers */}
              <div className="cc-drawer-row">
                {CITY_DRAWERS.map((d) =>
                  d.href ? (
                    <a key={d.label} href={d.href} className="cc-city-drawer">
                      <span className="cc-drawer-plate">{d.label}</span>
                      <span className="cc-drawer-pull-sm" />
                    </a>
                  ) : (
                    <button
                      key={d.label}
                      type="button"
                      className="cc-city-drawer"
                      onClick={() => void ask(d.prompt!)}
                    >
                      <span className="cc-drawer-plate">{d.label}</span>
                      <span className="cc-drawer-pull-sm" />
                    </button>
                  ),
                )}
              </div>

              <footer className="cc-cabinet-footer">
                Serving 34 Bay Area Cities &amp; Counties &middot; 10,722 Cataloged Datasets &middot; A Public Utility &middot;{" "}
                <a href="/catalog">The Catalog</a> &middot; <a href="/benchmark">Benchmark</a> &middot;{" "}
                <a href="/api/health">Health</a>
              </footer>
            </div>
          </section>

          {/* Phone-only clean Recent Live Inquiries (NO wooden cabinet) */}
          <section className="cc-mobile-recent" aria-label="Recent Live Inquiries">
            <h2 className="cc-mobile-section-title">RECENT LIVE INQUIRIES</h2>
            <div className="cc-mobile-cards">
              {liveCards.slice(0, 3).map((card, idx) => (
                <article key={idx} className="cc-mobile-card">
                  <span className="cc-live-stamp">LIVE</span>
                  <div className="cc-live-meta">{card.meta}</div>
                  <button
                    type="button"
                    className="cc-live-q"
                    style={{ marginTop: 4 }}
                    onClick={() => void ask(card.question)}
                  >
                    Q: {card.question}
                  </button>
                  <div className="cc-live-a" style={{ marginTop: 3 }}>
                    A: {card.answer}
                  </div>
                  <div className="cc-live-src" style={{ marginTop: 6 }}>
                    Source:{" "}
                    <a href={card.sourceUrl} target={card.sourceUrl.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
                      {card.sourceLabel}
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <footer className="cc-mobile-footer">
            34 Bay Area Cities &amp; Counties &middot; 10,722 Datasets &middot;{" "}
            <a href="/catalog">Browse the catalog</a>
          </footer>
        </>
      )}
    </div>
  );
}
