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

interface ExampleShowcaseItem {
  pill: string;
  question: string;
  answer: string;
  sourceLabel: string;
  sourceUrl: string;
}

const EXAMPLE_SHOWCASE: ExampleShowcaseItem[] = [
  {
    pill: "Open potholes in SF",
    question: "How many open pothole reports does SF have?",
    answer: "574 open pothole reports in San Francisco (Street Defect: pavement defect, status Open).",
    sourceLabel: "data.sfgov.org",
    sourceUrl: "https://data.sfgov.org/d/vw6y-z8j6",
  },
  {
    pill: "SF street trees",
    question: "How many street trees does San Francisco have?",
    answer: "144,734 street trees in San Francisco's Street Tree Inventory.",
    sourceLabel: "data.sfgov.org",
    sourceUrl: "https://data.sfgov.org/d/tkzw-k3nq",
  },
  {
    pill: "San Jose poor streets",
    question: "How many street segments in San Jose are rated Poor?",
    answer: "1,904 street segments rated Poor in San Jose's Pavement Conditions Index.",
    sourceLabel: "data.sanjoseca.gov",
    sourceUrl: "https://data.sanjoseca.gov/dataset/pavement-conditions-index",
  },
  {
    pill: "Oakland top 311",
    question: "What was the most common Oakland 311 request in Nov 2026?",
    answer: "Illegal dumping, with 1,578 requests in Oakland's 311 Service Requests.",
    sourceLabel: "data.oaklandca.gov",
    sourceUrl: "https://data.oaklandca.gov/",
  },
];

const HERO_PILLS = EXAMPLE_SHOWCASE.slice(0, 3);

const SPOTLIGHT_TOPICS: Array<{ id: string; label: string; cmd: string }> = [
  { id: "potholes", label: "Potholes", cmd: "potholes" },
  { id: "illegal-dumping", label: "Illegal dumping", cmd: "dumping" },
  { id: "street-cleaning", label: "Street cleaning", cmd: "street cleaning" },
  { id: "abandoned-vehicles", label: "Abandoned cars", cmd: "abandoned cars" },
  { id: "graffiti", label: "Graffiti", cmd: "graffiti" },
  { id: "storm-drains", label: "Storm drains", cmd: "storm drains" },
  { id: "earthquakes", label: "Earthquakes (USGS)", cmd: "earthquakes" },
  { id: "weather-alerts", label: "Storm alerts (NWS)", cmd: "weather alerts" },
];

const TOPIC_CMD_MAP: Record<string, string> = {
  potholes: "potholes",
  "illegal-dumping": "dumping",
  "street-cleaning": "street cleaning",
  "abandoned-vehicles": "abandoned cars",
  encampments: "encampments",
  graffiti: "graffiti",
  "storm-drains": "storm drains",
  "streetlights-trees": "streetlights",
  earthquakes: "earthquakes",
  "weather-alerts": "weather alerts",
  "city-digest": "311",
};

function makeSubscribeCommand(
  cityKey: string,
  topicId: string,
  cadence: "daily" | "weekly",
  cities: CityOption[],
): string {
  const topicWord = TOPIC_CMD_MAP[topicId] ?? topicId;
  if (topicId === "earthquakes" || topicId === "weather-alerts") {
    return `SUBSCRIBE ${topicWord} ${cadence}`;
  }
  const cityName =
    cityKey === "san-francisco"
      ? "SF"
      : cities.find((c) => c.key === cityKey)?.name ?? cityKey.replace(/-/g, " ");
  return `SUBSCRIBE ${cityName} ${topicWord} ${cadence}`;
}

const FALLBACK_CITIES: CityOption[] = [
  { key: "san-francisco", name: "San Francisco", live311: true },
  { key: "oakland", name: "Oakland", live311: true },
  { key: "berkeley", name: "Berkeley", live311: true },
  { key: "san-jose", name: "San Jose", live311: true },
  { key: "palo-alto", name: "Palo Alto", live311: true },
];

const FALLBACK_TOPICS: TopicOption[] = [
  { id: "potholes", label: "Potholes & road damage" },
  { id: "illegal-dumping", label: "Illegal dumping & trash" },
  { id: "street-cleaning", label: "Street & sidewalk cleaning" },
  { id: "abandoned-vehicles", label: "Abandoned vehicles & parking" },
  { id: "encampments", label: "Encampments" },
  { id: "graffiti", label: "Graffiti" },
  { id: "storm-drains", label: "Storm drains, flooding & sewers" },
  { id: "streetlights-trees", label: "Streetlights out & fallen trees" },
  { id: "earthquakes", label: "Bay Area earthquakes (USGS)", regional: true },
  { id: "weather-alerts", label: "Storm, wind & flood alerts (NWS)", regional: true },
  { id: "city-digest", label: "City 311 & open-data digest" },
];

const FOLLOW_UP_PILLS = [
  { label: "Open potholes in SF", query: "How many open pothole reports does SF have?" },
  { label: "Top Oakland 311 requests", query: "What was the most common Oakland 311 request in Nov 2026?" },
  { label: "San Jose poor-rated streets", query: "How many street segments in San Jose are rated Poor?" },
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

function TopicIcon({ id }: { id: string }) {
  const props = {
    width: 13,
    height: 13,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (id) {
    case "potholes":
      return (
        <svg {...props}>
          <path d="M5 2L3 14M11 2l2 12M8 3v2M8 7v2M8 11v2" />
        </svg>
      );
    case "illegal-dumping":
      return (
        <svg {...props}>
          <path d="M3 4.5h10M5.5 4.5V3h5v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
        </svg>
      );
    case "street-cleaning":
      return (
        <svg {...props}>
          <path d="M9.5 2.5L4 12.5M3 13.5h5l1-3-3.5-2" />
        </svg>
      );
    case "abandoned-vehicles":
      return (
        <svg {...props}>
          <path d="M2.5 9.5l1.2-3.5h8.6l1.2 3.5M2 9.5h12v3H2v-3z" />
          <circle cx="4.5" cy="12.5" r="1" />
          <circle cx="11.5" cy="12.5" r="1" />
        </svg>
      );
    case "graffiti":
      return (
        <svg {...props}>
          <path d="M6 5h4v8.5H6zM7 5V3.2h2V5M11.5 2.5l1.5-.8M12 4.2h1.5" />
        </svg>
      );
    case "storm-drains":
      return (
        <svg {...props}>
          <path d="M3 4h10M4 7.5h8M5 11h6M8 4v7" />
        </svg>
      );
    case "earthquakes":
      return (
        <svg {...props}>
          <path d="M1.5 8h2.8l1.6-4.5 2.4 9 1.8-5.5 1.4 1h3" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <path d="M8 2.5a4 4 0 0 0-4 4v3l-1.2 1.8h10.4L12 9.5v-3a4 4 0 0 0-4-4zM6.8 13.3a1.4 1.4 0 0 0 2.4 0" />
        </svg>
      );
  }
}

function ChatBubbleIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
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
  const [badge, setBadge] = useState<Badge | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [convId, setConvId] = useState<string>("");
  const [cityOptions, setCityOptions] = useState<CityOption[]>(FALLBACK_CITIES);
  const [topicOptions, setTopicOptions] = useState<TopicOption[]>(FALLBACK_TOPICS);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);

  // Landing-page 311 live preview + iMessage handoff state
  const [spotCity, setSpotCity] = useState("san-francisco");
  const [spotTopic, setSpotTopic] = useState("potholes");
  const [spotCadence, setSpotCadence] = useState<"daily" | "weekly">("weekly");
  const [spotBusy, setSpotBusy] = useState(false);
  const [spotError, setSpotError] = useState<string | null>(null);
  const [spotDigest, setSpotDigest] = useState<DigestPreview | null>(null);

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

  async function previewFromSpotlight() {
    if (!spotCity || spotBusy) return;
    setSpotBusy(true);
    setSpotError(null);
    try {
      const r = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewOnly: true,
          city: spotCity,
          topic: spotTopic,
          cadence: spotCadence,
        }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? `Error ${r.status}`);
      setSpotDigest(b.digest ?? null);
    } catch (e) {
      setSpotError((e as Error).message);
    } finally {
      setSpotBusy(false);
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

  const stampModel = shortModelName(badge?.model);
  const stampSeconds = badge?.latencyMs ? `${(badge.latencyMs / 1000).toFixed(1)}s` : "2.2s";
  const ctaLabel = phoneNumber ? `Text START to ${displayPhone}` : "Text line opening soon";
  const smsHref = phoneNumber ? `sms:${phoneNumber}?&body=START` : undefined;
  const spotCommand = makeSubscribeCommand(spotCity, spotTopic, spotCadence, cityOptions);
  const spotSmsHref = phoneNumber
    ? `sms:${phoneNumber}?&body=${encodeURIComponent(spotCommand)}`
    : undefined;

  return (
    <div className="cc-shell">
      {/* ---------- Header ---------- */}
      <header className="cc-header">
        <div className="cc-header-inner">
          <button type="button" className="cc-brand" onClick={goHome}>
            <CardBoxLogo size={36} />
            <div>
              <div className="cc-brand-title">CIVIC CATALOGER</div>
              <div className="cc-brand-sub">Bay Area Public Open Data</div>
            </div>
          </button>

          <nav className="cc-nav" aria-label="Primary">
            <button
              type="button"
              onClick={() => {
                setChatOpen(false);
                setTimeout(() => {
                  document.getElementById("alerts-311")?.scrollIntoView({ behavior: "smooth" });
                }, 40);
              }}
            >
              311 Alerts
            </button>
            <a href="/catalog">Cities</a>
            <a href="/catalog">Catalog</a>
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
              </>
            ) : (
              <>
                <div className="cc-mobile-inline-nav">
                  <button
                    type="button"
                    onClick={() => {
                      document.getElementById("alerts-311")?.scrollIntoView({ behavior: "smooth" });
                    }}
                  >
                    311 Alerts
                  </button>
                  <a href="/catalog">Cities</a>
                  <a href="/catalog">Catalog</a>
                </div>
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
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setChatOpen(false);
                setTimeout(() => {
                  document.getElementById("alerts-311")?.scrollIntoView({ behavior: "smooth" });
                }, 40);
              }}
            >
              311 Alerts
            </button>
            <button type="button" onClick={() => { setChatOpen(true); setMenuOpen(false); }}>Web Chat</button>
            <a href="/catalog">Browse 10,722 Datasets</a>
            <a href="/benchmark">Benchmark</a>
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
              <h1 className="cc-h1">
                Citywide open data,
                <br />
                one text away.
              </h1>
              <p className="cc-lead">
                Ask about Bay Area cities or get live 311 &amp; hazard alerts &mdash; cited from official public records.
              </p>

              <div className="cc-cta-row">
                {smsHref ? (
                  <a href={smsHref} className="cc-btn-green cc-btn-green-hero">
                    <ChatBubbleIcon size={19} />
                    <span>{ctaLabel}</span>
                  </a>
                ) : (
                  <button type="button" className="cc-btn-green cc-btn-green-hero" onClick={focusSearch}>
                    <ChatBubbleIcon size={19} />
                    <span>Text line opening soon &mdash; ask below</span>
                  </button>
                )}
              </div>

              <p className="cc-cta-caption">
                Free public service &middot; No app or account needed.
              </p>

              <p className="cc-web-divider">Or try from the web page</p>

              <section className="cc-index-box" aria-label="Ask from the web page">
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
                    placeholder="Ask about San Francisco, Oakland, Palo Alto..."
                    maxLength={500}
                    aria-label="Ask a question about Bay Area cities"
                  />
                  <button type="submit" className="cc-btn-brass" disabled={busy || !draft.trim()}>
                    Ask
                  </button>
                </form>
                <div className="cc-example-chips">
                  {HERO_PILLS.map((ex) => (
                    <button
                      key={ex.pill}
                      type="button"
                      className="cc-chip"
                      onClick={() => void ask(ex.question)}
                    >
                      {ex.pill}
                    </button>
                  ))}
                </div>
              </section>
            </div>

            {/* Rolling iPhone Preview (Desktop only) */}
            <div className="cc-phone-col" aria-label="Example text conversations">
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

                  <div className="cc-ios-viewport">
                    <div className="cc-ios-track">
                      {[...EXAMPLE_SHOWCASE, ...EXAMPLE_SHOWCASE].map((ex, idx) => (
                        <div key={idx} className="cc-ios-pair">
                          <button
                            type="button"
                            className="cc-ios-blue cc-ios-clickable"
                            onClick={() => void ask(ex.question)}
                            tabIndex={idx >= EXAMPLE_SHOWCASE.length ? -1 : 0}
                          >
                            {ex.question}
                          </button>
                          <div className="cc-ios-gray">
                            {ex.answer}
                            <a
                              href={ex.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="cc-ios-source"
                              tabIndex={idx >= EXAMPLE_SHOWCASE.length ? -1 : 0}
                            >
                              Source: {ex.sourceLabel}
                            </a>
                          </div>
                        </div>
                      ))}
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

          {/* ---------- Live 311 & Bay Area Alerts Spotlight ---------- */}
          <section className="cc-alerts-wrap" id="alerts-311" aria-label="Live 311 and Bay Area Alerts">
            <div className="cc-alerts-card">
              <div className="cc-alerts-badge">LIVE 311 &amp; BAY AREA ALERTS</div>
              <h2 className="cc-alerts-title">Track your neighborhood, daily or weekly.</h2>
              <p className="cc-alerts-sub">
                Follow 8 live 311 categories plus real-time USGS earthquakes &amp; NWS storm alerts across 34 cities.
              </p>

              <div className="cc-topic-pills" role="list" aria-label="Alert topics">
                {SPOTLIGHT_TOPICS.map((t) => {
                  const active = spotTopic === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={active ? "cc-topic-pill active" : "cc-topic-pill"}
                      onClick={() => {
                        setSpotTopic(t.id);
                        setSpotDigest(null);
                      }}
                    >
                      <TopicIcon id={t.id} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="cc-alerts-bar">
                <select
                  className="cc-alerts-select"
                  aria-label="Pick a city"
                  value={spotCity}
                  onChange={(e) => {
                    setSpotCity(e.target.value);
                    setSpotDigest(null);
                  }}
                >
                  <optgroup label="Live 311 alerts">
                    {cityOptions
                      .filter((c) => c.live311)
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                  {cityOptions.some((c) => !c.live311) && (
                    <optgroup label="All Bay Area cities (open-data digest)">
                      {cityOptions
                        .filter((c) => !c.live311)
                        .map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.name}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>

                <select
                  className="cc-alerts-select cc-alerts-select-topic"
                  aria-label="Pick an alert topic"
                  value={spotTopic}
                  onChange={(e) => {
                    setSpotTopic(e.target.value);
                    setSpotDigest(null);
                  }}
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

                <select
                  className="cc-alerts-select cc-alerts-select-cadence"
                  aria-label="Alert cadence"
                  value={spotCadence}
                  onChange={(e) => {
                    setSpotCadence(e.target.value as "daily" | "weekly");
                    setSpotDigest(null);
                  }}
                >
                  <option value="weekly">Weekly</option>
                  <option value="daily">Daily</option>
                </select>

                <button
                  type="button"
                  className="cc-btn-outline cc-alerts-preview-btn"
                  disabled={spotBusy}
                  onClick={() => void previewFromSpotlight()}
                >
                  {spotBusy ? "Loading preview..." : "Preview live digest"}
                </button>

                {spotSmsHref ? (
                  <a href={spotSmsHref} className="cc-btn-green cc-alerts-submit">
                    <ChatBubbleIcon size={15} />
                    <span>Subscribe by text</span>
                  </a>
                ) : null}
              </div>

              {phoneNumber && (
                <p className="cc-alerts-sms-hint">
                  Or text <code>{spotCommand}</code> to <strong>{displayPhone}</strong> for automatic{" "}
                  {spotCadence} updates &middot; Reply <code>UNSUBSCRIBE</code> anytime.
                </p>
              )}

              {spotError && <div className="cc-msg-error" style={{ marginTop: 10 }}>{spotError}</div>}

              {spotDigest && (
                <div className="cc-spot-digest">
                  <div className="cc-sub-head">
                    <span className="cc-sub-badge">
                      LIVE PREVIEW &middot; {spotDigest.cadence.toUpperCase()}
                    </span>
                    <button
                      type="button"
                      className="cc-sub-dismiss"
                      onClick={() => setSpotDigest(null)}
                    >
                      Close preview
                    </button>
                  </div>
                  <div className="cc-sub-digest-headline">{spotDigest.headline}</div>
                  <div className="cc-sub-digest-period">{spotDigest.periodLabel}</div>
                  {spotDigest.breakdown.length > 0 && (
                    <ul className="cc-sub-breakdown">
                      {spotDigest.breakdown.map((b, bi) => (
                        <li key={bi}>
                          <span>{b.label}</span>
                          {spotDigest.live311 && <strong>{b.count.toLocaleString()}</strong>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {spotDigest.note && <div className="cc-sub-note">{spotDigest.note}</div>}
                  <div className="cc-msg-source">
                    Source:{" "}
                    <a
                      href={spotDigest.sourceUrl}
                      target={spotDigest.sourceUrl.startsWith("http") ? "_blank" : undefined}
                      rel="noreferrer"
                    >
                      {spotDigest.sourceTitle} ↗
                    </a>
                    {spotSmsHref && (
                      <>
                        {" · "}
                        <a href={spotSmsHref}>Get this {spotDigest.cadence} by text ↗</a>
                      </>
                    )}
                  </div>
                </div>
              )}

              <p className="cc-alerts-foot">
                Live 311 feeds for SF, Oakland, Berkeley, San Jose &amp; Palo Alto &middot; Open-data digests for all 34 Bay Area cities.
              </p>
            </div>
          </section>

          {/* Phone-only curated Example Answers (desktop shows these rolling in the iPhone) */}
          <section className="cc-mobile-recent" aria-label="Example Answers">
            <h2 className="cc-mobile-section-title">EXAMPLE ANSWERS</h2>
            <div className="cc-mobile-cards">
              {EXAMPLE_SHOWCASE.slice(0, 3).map((ex) => (
                <article key={ex.question} className="cc-mobile-card">
                  <button
                    type="button"
                    className="cc-example-q"
                    onClick={() => void ask(ex.question)}
                  >
                    {ex.question}
                  </button>
                  <div className="cc-example-a">{ex.answer}</div>
                  <div className="cc-live-src" style={{ marginTop: 6 }}>
                    Source:{" "}
                    <a href={ex.sourceUrl} target="_blank" rel="noreferrer">
                      {ex.sourceLabel}
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <footer className="cc-clean-footer">
            Covers 34 Bay Area cities &amp; counties &middot; 10,722 official datasets &middot;{" "}
            <a href="/catalog">Browse catalog</a> &middot; <a href="/benchmark">Benchmark</a>
          </footer>
        </>
      )}
    </div>
  );
}
