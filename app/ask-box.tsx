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

interface ContactInfo {
  name: string;
  phone: string;
  url: string;
}

interface Exchange {
  question: string;
  reply?: string;
  sources?: Source[];
  contact?: ContactInfo | null;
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
  pill?: string;
  question: string;
  answer: string;
  shortAnswer: string;
  sourceLabel: string;
  sourceUrl: string;
  smsCommand?: string;
}

const EXAMPLE_SHOWCASE: ExampleShowcaseItem[] = [
  {
    pill: "Open potholes in SF",
    question: "Heard SF has 2,000 open potholes — what's the real number?",
    answer: "574 open pothole reports in San Francisco (Street Defect: pavement defect, status Open).",
    shortAnswer: "574 open",
    sourceLabel: "data.sfgov.org",
    sourceUrl: "https://data.sfgov.org/d/vw6y-z8j6",
  },
  {
    question: "SUBSCRIBE SF potholes weekly",
    answer: "Subscribed (weekly) to San Francisco — Potholes & road damage. Latest 7 days: 197 cases. Reply ALERTS OFF anytime.",
    shortAnswer: "Weekly 311 digest",
    sourceLabel: "data.sfgov.org",
    sourceUrl: "https://data.sfgov.org/d/vw6y-z8j6",
    smsCommand: "SUBSCRIBE SF potholes weekly",
  },
  {
    pill: "SF street trees",
    question: "How many street trees does San Francisco have?",
    answer: "144,734 street trees in San Francisco's Street Tree Inventory.",
    shortAnswer: "144,734 trees",
    sourceLabel: "data.sfgov.org",
    sourceUrl: "https://data.sfgov.org/d/tkzw-k3nq",
  },
  {
    pill: "San Jose poor streets",
    question: "How many street segments in San Jose are rated Poor?",
    answer: "1,904 street segments rated Poor in San Jose's Pavement Conditions Index.",
    shortAnswer: "1,904 segments",
    sourceLabel: "data.sanjoseca.gov",
    sourceUrl: "https://data.sanjoseca.gov/dataset/pavement-conditions-index",
  },
  {
    question: "SUBSCRIBE earthquakes daily",
    answer: "Subscribed (daily) to Bay Area earthquakes (USGS). Latest 24h: 20 earthquakes (M1.5+). Reply ALERTS OFF anytime.",
    shortAnswer: "Live USGS feed",
    sourceLabel: "earthquake.usgs.gov",
    sourceUrl: "https://earthquake.usgs.gov/",
    smsCommand: "SUBSCRIBE earthquakes daily",
  },
];

const HERO_PILLS = [
  { label: "Open potholes in SF", query: "How many open pothole reports does SF have?" },
  { label: "SF street trees", query: "How many street trees does San Francisco have?" },
  { label: "San Jose poor streets", query: "How many street segments in San Jose are rated Poor?" },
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

function BayAreaLogo({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <clipPath id="bayLogoClip">
          <circle cx="24" cy="24" r="21" />
        </clipPath>
      </defs>
      <circle cx="24" cy="24" r="21.5" fill="#F9EFE0" stroke="#1B6B54" strokeWidth="1.6" />
      <g clipPath="url(#bayLogoClip)">
        {/* Sunlit sky & soft sun rays */}
        <circle cx="24" cy="23" r="10" fill="#F3D8A8" />
        <g stroke="#E3BC82" strokeWidth="1.2" strokeLinecap="round" opacity="0.65">
          <line x1="24" y1="6" x2="24" y2="10" />
          <line x1="15" y1="9" x2="17" y2="12" />
          <line x1="33" y1="9" x2="31" y2="12" />
          <line x1="9" y1="15" x2="12" y2="17" />
          <line x1="39" y1="15" x2="36" y2="17" />
        </g>
        {/* Soft distant hills */}
        <path d="M2 31 Q13 24 24 28 T46 29 L46 46 L2 46 Z" fill="#89AE9F" />
        {/* Stylized Golden Gate Bridge */}
        <g stroke="#B86B43" strokeWidth="1.6" strokeLinecap="round" fill="none">
          <line x1="15" y1="15" x2="15" y2="33" />
          <line x1="33" y1="15" x2="33" y2="33" />
          <line x1="13.5" y1="19" x2="16.5" y2="19" strokeWidth="1.2" />
          <line x1="31.5" y1="19" x2="34.5" y2="19" strokeWidth="1.2" />
          <line x1="13.5" y1="24" x2="16.5" y2="24" strokeWidth="1.2" />
          <line x1="31.5" y1="24" x2="34.5" y2="24" strokeWidth="1.2" />
          <path d="M2 27 Q8.5 27 15 16 Q24 29 33 16 Q39.5 27 46 27" strokeWidth="1.4" />
          <line x1="2" y1="28.5" x2="46" y2="28.5" strokeWidth="1.8" />
        </g>
        {/* Bay water */}
        <rect x="2" y="32" width="44" height="14" fill="#1B6B54" />
        <path d="M8 36 Q14 34.5 20 36 T32 36 T42 36" stroke="#D5EAE2" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
        <path d="M12 40 Q18 38.8 24 40 T36 40" stroke="#D5EAE2" strokeWidth="1.1" strokeLinecap="round" opacity="0.55" />
      </g>
    </svg>
  );
}

function BayAreaBackdrop() {
  return (
    <div className="cc-bay-backdrop" aria-hidden="true">
      <svg
        viewBox="0 0 1440 340"
        preserveAspectRatio="xMidYMax slice"
        className="cc-bay-svg"
        fill="none"
      >
        {/* Distant mist hills */}
        <path
          d="M0 190 Q170 120 360 175 T760 185 T1140 160 Q1300 142 1440 172 L1440 340 L0 340 Z"
          fill="#DDE8EA"
          opacity="0.72"
        />
        <path
          d="M0 222 Q240 170 490 215 T1010 218 Q1230 195 1440 215 L1440 340 L0 340 Z"
          fill="#CFE0E4"
          opacity="0.78"
        />

        {/* Soft muted Golden Gate Bridge silhouette near center-right */}
        <g stroke="#C69577" fill="none" opacity="0.55">
          {/* Main cables */}
          <path d="M510 210 Q605 205 660 95 Q765 210 870 95 Q925 205 1020 210" strokeWidth="3" />
          {/* Road deck */}
          <line x1="485" y1="212" x2="1045" y2="212" strokeWidth="4.5" />
          {/* Left tower */}
          <line x1="654" y1="92" x2="654" y2="246" strokeWidth="5" />
          <line x1="666" y1="92" x2="666" y2="246" strokeWidth="5" />
          <line x1="654" y1="120" x2="666" y2="120" strokeWidth="3.5" />
          <line x1="654" y1="152" x2="666" y2="152" strokeWidth="3.5" />
          <line x1="654" y1="184" x2="666" y2="184" strokeWidth="3.5" />
          {/* Right tower */}
          <line x1="864" y1="92" x2="864" y2="246" strokeWidth="5" />
          <line x1="876" y1="92" x2="876" y2="246" strokeWidth="5" />
          <line x1="864" y1="120" x2="876" y2="120" strokeWidth="3.5" />
          <line x1="864" y1="152" x2="876" y2="152" strokeWidth="3.5" />
          <line x1="864" y1="184" x2="876" y2="184" strokeWidth="3.5" />
          {/* Subtle suspender wires */}
          <g strokeWidth="1.2" opacity="0.65">
            <line x1="690" y1="142" x2="690" y2="212" />
            <line x1="715" y1="166" x2="715" y2="212" />
            <line x1="740" y1="182" x2="740" y2="212" />
            <line x1="765" y1="190" x2="765" y2="212" />
            <line x1="790" y1="182" x2="790" y2="212" />
            <line x1="815" y1="166" x2="815" y2="212" />
            <line x1="840" y1="142" x2="840" y2="212" />
          </g>
        </g>

        {/* Subtle SF skyline silhouettes on far right */}
        <g fill="#D1DEE2" opacity="0.85">
          {/* Transamerica-style spire */}
          <polygon points="1220,210 1236,92 1252,210" />
          <rect x="1182" y="148" width="28" height="70" rx="2" />
          <rect x="1264" y="138" width="32" height="80" rx="2" />
          <rect x="1308" y="160" width="26" height="58" rx="2" />
        </g>

        {/* Bay water curve */}
        <path
          d="M0 245 Q360 232 720 250 T1440 242 L1440 340 L0 340 Z"
          fill="#DAE8EC"
        />

        {/* Warm sunlit sand shoreline sweeping from right to bottom */}
        <path
          d="M420 340 Q620 278 860 272 Q1120 264 1440 226 L1440 340 Z"
          fill="#EFE5D4"
        />
        <path
          d="M0 318 Q280 296 540 320 T1060 315 Q1270 302 1440 312 L1440 340 L0 340 Z"
          fill="#EAE0CE"
          opacity="0.85"
        />

        {/* Soft pastel neighborhood houses & trees on right */}
        <g opacity="0.82">
          {/* House 1 */}
          <rect x="1256" y="218" width="44" height="36" fill="#FAF6EE" stroke="#DDD2BF" strokeWidth="1.2" />
          <polygon points="1252,218 1278,196 1304,218" fill="#D4A387" />
          <rect x="1272" y="232" width="12" height="14" rx="1" fill="#BACCD1" />
          {/* House 2 */}
          <rect x="1312" y="206" width="52" height="48" fill="#F6F0E4" stroke="#DDD2BF" strokeWidth="1.2" />
          <polygon points="1308,206 1338,182 1368,206" fill="#B5C9C0" />
          <rect x="1325" y="220" width="10" height="12" rx="1" fill="#C4D4D8" />
          <rect x="1342" y="220" width="10" height="12" rx="1" fill="#C4D4D8" />
          {/* House 3 */}
          <rect x="1372" y="224" width="42" height="34" fill="#FAF6EE" stroke="#DDD2BF" strokeWidth="1.2" />
          <polygon points="1368,224 1393,204 1418,224" fill="#D9B88C" />
          {/* Soft trees */}
          <circle cx="1238" cy="240" r="14" fill="#A9C4B8" />
          <circle cx="1308" cy="246" r="12" fill="#9BB9AB" />
          <circle cx="1416" cy="244" r="15" fill="#A9C4B8" />
        </g>
      </svg>
    </div>
  );
}

function ConeIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.5 5h5l4.2 16H7.3L11.5 5z" />
      <path d="M4.5 21h19" />
      <path d="M9.6 12.5h8.8" />
      <path d="M8.5 16.8h11" />
    </svg>
  );
}

function DigestIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="6" width="20" height="18" rx="3" />
      <path d="M4 11h20" />
      <path d="M9 3.5v4.5M19 3.5v4.5" />
      <path d="M9 15.5h5M9 19h8" />
    </svg>
  );
}

function PulseIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 15h4.5l2.5-6.5 3.5 13 2.5-8.5 2 2h6" />
    </svg>
  );
}

function RecordsIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <ellipse cx="12" cy="5.5" rx="7" ry="2.5" />
      <path d="M5 5.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5" />
      <path d="M5 10.5v5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-5" />
    </svg>
  );
}

function SourceLinkIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}

function CompassHonestIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 9.5l3.5 3.5 7.5-8" />
    </svg>
  );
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
      contact?: ContactInfo | null;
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
                contact: b.contact ?? null,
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
            <BayAreaLogo size={38} />
            <div className="cc-brand-title">Civic Cataloger</div>
          </button>

          <nav className="cc-nav" aria-label="Primary">
            <a href="/catalog">Cities</a>
            <a href="/catalog">Catalog</a>
            <a href="/benchmark">Accuracy</a>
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
                {smsHref && (
                  <a href={smsHref} className="cc-header-phone-pill cc-desktop-only">
                    Text {displayPhone}
                  </a>
                )}
                <div className="cc-mobile-inline-nav">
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
            <button type="button" onClick={() => { setChatOpen(true); setMenuOpen(false); }}>Web Chat</button>
            <a href="/catalog">Browse 10,722 Datasets</a>
            <a href="/benchmark">Accuracy Test</a>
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
                  const split = x.reply ? splitReply(x.reply) : { body: "", link: null };
                  const link = split.link;
                  const contactText = x.contact ? `For this, try ${x.contact.name}: ${x.contact.phone}.` : "";
                  const body = contactText && split.body.endsWith(`\n${contactText}`) ? split.body.slice(0, -contactText.length - 1) : split.body;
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
                            {x.contact && (
                              <div className="cc-msg-contact">
                                For this, try{" "}
                                <a href={x.contact.url} target="_blank" rel="noreferrer">
                                  {x.contact.name} ↗
                                </a>
                                : {x.contact.phone}
                              </div>
                            )}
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
                  <button type="submit" className="cc-btn-accent" disabled={busy || !draft.trim()}>
                    {busy ? "..." : "Ask"}
                  </button>
                </form>
              </div>
            </section>
          </main>

          <footer className="cc-slate-footer">
            Serving 34 Bay Area Cities &amp; Counties &middot; 10,722 Cataloged Datasets &middot; Same answers as the text line &middot;{" "}
            <a href="/catalog">Browse catalog</a>
          </footer>
        </>
      ) : (
        /* ---------- Bay Area Civic Landing View ---------- */
        <>
          <section className="cc-hero-band">
            <BayAreaBackdrop />
            <main className="cc-hero-wrap">
              <div className="cc-hero-left">
                <h1 className="cc-h1">
                  Heard a number at city hall? Check it by text.
                </h1>
                <p className="cc-lead">
                  Real numbers from Bay Area city records and live 311 data &mdash; with the source. Free, no app.
                </p>

                <div className="cc-cta-row">
                  {smsHref ? (
                    <a href={smsHref} className="cc-btn-green cc-btn-green-hero">
                      <ChatBubbleIcon size={20} />
                      <span>{ctaLabel}</span>
                    </a>
                  ) : (
                    <button type="button" className="cc-btn-green cc-btn-green-hero" onClick={focusSearch}>
                      <ChatBubbleIcon size={20} />
                      <span>Text line opening soon &mdash; ask below</span>
                    </button>
                  )}
                </div>

                <p className="cc-cta-caption">
                  Free &middot; No app &middot; No account &middot; Phone numbers never stored
                </p>

                <section className="cc-ask-card" aria-label="Try checking a number on the web">
                  <div className="cc-ask-card-label">Or try it right here</div>
                  <form
                    className="cc-ask-form"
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
                      placeholder="Ask about SF, Oakland, San Jose..."
                      maxLength={500}
                      aria-label="Ask a question about Bay Area cities"
                    />
                    <button type="submit" className="cc-btn-accent" disabled={busy}>
                      Ask
                    </button>
                  </form>
                  <div className="cc-example-chips">
                    {HERO_PILLS.map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        className="cc-chip"
                        onClick={() => void ask(ex.query)}
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                  <p className="cc-box-note cc-mobile-only-block">
                    Answers come only from Bay Area cities&apos; public data. If the data isn&apos;t there, it says so.
                  </p>
                </section>
                <p className="cc-box-note cc-desktop-only-block">
                  Answers come only from Bay Area cities&apos; public data. If the data isn&apos;t there, it says so instead of guessing.
                </p>
              </div>

              {/* Rolling iPhone Preview (Desktop) */}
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
                      <span style={{ color: "#1B6B54", fontSize: 18, fontWeight: 500 }}>‹</span>
                      <div className="cc-ios-contact">
                        <div className="cc-ios-avatar">
                          <BayAreaLogo size={26} />
                        </div>
                        <span className="cc-ios-name">Civic Cataloger</span>
                      </div>
                      <span style={{ width: 18 }} />
                    </div>

                    <div className="cc-ios-viewport">
                      <div className="cc-ios-track">
                        {[...EXAMPLE_SHOWCASE, ...EXAMPLE_SHOWCASE].map((ex, idx) => {
                          const cmdHref =
                            ex.smsCommand && phoneNumber
                              ? `sms:${phoneNumber}?&body=${encodeURIComponent(ex.smsCommand)}`
                              : null;
                          return (
                            <div key={idx} className="cc-ios-pair">
                              {cmdHref ? (
                                <a
                                  href={cmdHref}
                                  className="cc-ios-out cc-ios-clickable"
                                  tabIndex={idx >= EXAMPLE_SHOWCASE.length ? -1 : 0}
                                >
                                  {ex.question}
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  className="cc-ios-out cc-ios-clickable"
                                  onClick={() => void ask(ex.question)}
                                  tabIndex={idx >= EXAMPLE_SHOWCASE.length ? -1 : 0}
                                >
                                  {ex.question}
                                </button>
                              )}
                              <div className="cc-ios-in">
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
                          );
                        })}
                      </div>
                    </div>

                    <div className="cc-ios-composer">
                      <div className="cc-ios-plus">+</div>
                      <div className="cc-ios-input">Text Message</div>
                    </div>
                  </div>
                </div>
                <p className="cc-phone-caption">Live scrolling examples &middot; hover to pause, tap any to try</p>
              </div>
            </main>
          </section>

          {/* ---------- 311 & Local Hazards Band ---------- */}
          <section className="cc-311-band" aria-labelledby="cc-311-heading">
            <div className="cc-section-inner">
              <h2 id="cc-311-heading" className="cc-section-heading cc-desktop-only-block">
                Track potholes, street issues, and local hazards
              </h2>
              <h2 className="cc-mobile-green-heading cc-mobile-only-block">
                311 &amp; LOCAL UPDATES
              </h2>

              <div className="cc-311-grid">
                <button
                  type="button"
                  className="cc-311-card"
                  onClick={() => void ask("How many open pothole reports does SF have?")}
                >
                  <div className="cc-311-card-head">
                    <span className="cc-311-icon">
                      <ConeIcon />
                    </span>
                    <div className="cc-311-card-text">
                      <div className="cc-311-card-title">Potholes &amp; Street Repairs</div>
                      <p className="cc-311-card-desc">
                        Live 311 counts for San Francisco, Oakland, Berkeley, and San Jose.
                      </p>
                    </div>
                  </div>
                </button>

                {phoneNumber ? (
                  <a
                    href={`sms:${phoneNumber}?&body=${encodeURIComponent("SUBSCRIBE SF potholes weekly")}`}
                    className="cc-311-card"
                  >
                    <div className="cc-311-card-head">
                      <span className="cc-311-icon">
                        <DigestIcon />
                      </span>
                      <div className="cc-311-card-text">
                        <div className="cc-311-card-title">Neighborhood 311 Digests</div>
                        <p className="cc-311-card-desc">
                          Text <strong>SUBSCRIBE SF potholes weekly</strong> to track local fixes by city.
                        </p>
                      </div>
                    </div>
                  </a>
                ) : (
                  <button
                    type="button"
                    className="cc-311-card"
                    onClick={() => void ask("What was the most common Oakland 311 request recently?")}
                  >
                    <div className="cc-311-card-head">
                      <span className="cc-311-icon">
                        <DigestIcon />
                      </span>
                      <div className="cc-311-card-text">
                        <div className="cc-311-card-title">Neighborhood 311 Digests</div>
                        <p className="cc-311-card-desc">
                          Text <strong>SUBSCRIBE SF potholes weekly</strong> to track local fixes by city.
                        </p>
                      </div>
                    </div>
                  </button>
                )}

                {phoneNumber ? (
                  <a
                    href={`sms:${phoneNumber}?&body=${encodeURIComponent("SUBSCRIBE earthquakes daily")}`}
                    className="cc-311-card"
                  >
                    <div className="cc-311-card-head">
                      <span className="cc-311-icon">
                        <PulseIcon />
                      </span>
                      <div className="cc-311-card-text">
                        <div className="cc-311-card-title">Earthquakes &amp; Storm Alerts</div>
                        <p className="cc-311-card-desc">
                          Text <strong>SUBSCRIBE earthquakes daily</strong> for live Bay Area USGS and weather updates.
                        </p>
                      </div>
                    </div>
                  </a>
                ) : (
                  <button
                    type="button"
                    className="cc-311-card"
                    onClick={() => void ask("How many street trees does San Francisco have?")}
                  >
                    <div className="cc-311-card-head">
                      <span className="cc-311-icon">
                        <PulseIcon />
                      </span>
                      <div className="cc-311-card-text">
                        <div className="cc-311-card-title">Earthquakes &amp; Storm Alerts</div>
                        <p className="cc-311-card-desc">
                          Text <strong>SUBSCRIBE earthquakes daily</strong> for live Bay Area USGS and weather updates.
                        </p>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* ---------- How It Works + Built For Trust ---------- */}
          <section className="cc-info-band">
            <div className="cc-section-inner">
              <div className="cc-how-block">
                <h2 className="cc-section-heading">How it works</h2>
                <div className="cc-steps-grid">
                  <div className="cc-step-item">
                    <span className="cc-step-num" aria-hidden="true">1</span>
                    <div>
                      <div className="cc-step-title">Text a question</div>
                      <p className="cc-step-desc">Ask about city numbers or 311 issues</p>
                    </div>
                  </div>
                  <div className="cc-step-item">
                    <span className="cc-step-num" aria-hidden="true">2</span>
                    <div>
                      <div className="cc-step-title">We check city records</div>
                      <p className="cc-step-desc">Searches official portals &amp; live 311 data</p>
                    </div>
                  </div>
                  <div className="cc-step-item">
                    <span className="cc-step-num" aria-hidden="true">3</span>
                    <div>
                      <div className="cc-step-title">Get the number &amp; link</div>
                      <p className="cc-step-desc">Exact count with source &amp; update date</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="cc-trust-block">
                <h2 className="cc-section-heading cc-desktop-only-block">Built for trust</h2>
                <h2 className="cc-mobile-green-heading cc-mobile-only-block">THREE PROMISES</h2>

                <div className="cc-trust-grid cc-desktop-only-grid">
                  <div className="cc-trust-item">
                    <span className="cc-trust-icon"><RecordsIcon /></span>
                    <div>
                      <div className="cc-trust-title">Real numbers only</div>
                      <p className="cc-trust-desc">Direct from official city records, never guessed.</p>
                    </div>
                  </div>
                  <div className="cc-trust-item">
                    <span className="cc-trust-icon"><SourceLinkIcon /></span>
                    <div>
                      <div className="cc-trust-title">Always the source</div>
                      <p className="cc-trust-desc">Every reply links the dataset and update date.</p>
                    </div>
                  </div>
                  <div className="cc-trust-item">
                    <span className="cc-trust-icon"><CompassHonestIcon /></span>
                    <div>
                      <div className="cc-trust-title">Honest when it can&apos;t</div>
                      <p className="cc-trust-desc">Tells you plainly when the data isn&apos;t there.</p>
                    </div>
                  </div>
                </div>

                <ul className="cc-mobile-promises cc-mobile-only-block">
                  <li>
                    <span className="cc-check-icon"><CheckIcon /></span>
                    <span>Real numbers only</span>
                  </li>
                  <li>
                    <span className="cc-check-icon"><CheckIcon /></span>
                    <span>Always the source</span>
                  </li>
                  <li>
                    <span className="cc-check-icon"><CheckIcon /></span>
                    <span>Honest when it can&apos;t</span>
                  </li>
                </ul>
              </div>
            </div>
          </section>

          <footer className="cc-slate-footer">
            34 Bay Area cities &amp; counties &middot; 10,722 official datasets &middot;{" "}
            <a href="/catalog">Browse catalog</a> &middot; <a href="/benchmark">Accuracy test</a>
          </footer>
        </>
      )}
    </div>
  );
}
