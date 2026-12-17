"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface Source { title: string; url: string; requestUrl?: string }
interface Exchange { question: string; reply?: string; sources?: Source[]; error?: string; latencyMs?: number | null }
interface Turn { channel: "linq" | "web"; question: string; reply: string; model: string | null; latencyMs: number | null; tokensPerSec: number | null; at: string }
interface Badge { model: string; latencyMs: number; tokensPerSec: number | null }

const EXAMPLES = [
  "How many street trees does San Francisco have?",
  "How many road problem reports are there in Palo Alto?",
  "What was the most common Oakland 311 request in October 2026?",
];

/** Splits a reply into its text and the trailing "Source: <url>" line the server adds. */
function splitReply(reply: string): { body: string; link: string | null } {
  const m = /\nSource: (\S+)$/.exec(reply);
  return m ? { body: reply.slice(0, m.index), link: m[1] } : { body: reply, link: null };
}

function conversationId(): string {
  try {
    const saved = sessionStorage.getItem("cc-conversation");
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem("cc-conversation", id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export default function AskBox() {
  const [thread, setThread] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [badge, setBadge] = useState<Badge | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadTurns = useCallback(async () => {
    try {
      const r = await fetch("/api/turns", { cache: "no-store" });
      const b = (await r.json()) as { turns: Turn[] };
      setTurns(b.turns);
      setBadge((cur) => cur ?? (b.turns.find((t) => t.model && t.latencyMs) ? { model: b.turns.find((t) => t.model)!.model!, latencyMs: b.turns.find((t) => t.latencyMs)!.latencyMs!, tokensPerSec: b.turns.find((t) => t.model)!.tokensPerSec } : null));
    } catch {
      /* the list just stays as it was */
    }
  }, []);

  useEffect(() => {
    void loadTurns();
    const t = setInterval(loadTurns, 15000);
    return () => clearInterval(t);
  }, [loadTurns]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [thread]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setDraft("");
    setThread((t) => [...t, { question: q }]);
    try {
      const r = await fetch("/api/brain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: q, conversation: conversationId() }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? `Error ${r.status}`);
      setThread((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, reply: b.reply, sources: b.sources, latencyMs: b.latencyMs } : x)));
      if (b.model && b.latencyMs) setBadge({ model: b.model, latencyMs: b.latencyMs, tokensPerSec: b.tokensPerSec });
      loadTurns();
    } catch (e) {
      setThread((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: (e as Error).message } : x)));
      setDraft(q);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section style={{ background: "#fffdf7", border: "1px solid #d8d0bd", borderRadius: 10, padding: 16 }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>No iPhone? Ask here</h2>
        <p style={{ margin: "0 0 12px", color: "#555", fontSize: 14 }}>Same answers as the text line: a number, and the city dataset it came from.</p>
        <div aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 420, overflowY: "auto" }}>
          {thread.map((x, i) => {
            const { body, link } = x.reply ? splitReply(x.reply) : { body: "", link: null };
            return (
              <div key={i}>
                <div style={{ alignSelf: "flex-end", marginLeft: "auto", maxWidth: "80%", background: "#1f6feb", color: "white", padding: "8px 12px", borderRadius: 16, width: "fit-content" }}>{x.question}</div>
                <div style={{ marginTop: 6, maxWidth: "85%", background: "#ece7da", padding: "8px 12px", borderRadius: 16, width: "fit-content" }}>
                  {x.reply ? (
                    <>
                      {body}
                      {link && (
                        <div style={{ fontSize: 13, marginTop: 4 }}>
                          Source: <a href={link} target="_blank" rel="noreferrer">{x.sources?.[x.sources.length - 1]?.title ?? link}</a>
                          {x.latencyMs ? <span style={{ color: "#777" }}> &middot; {(x.latencyMs / 1000).toFixed(1)} s</span> : null}
                        </div>
                      )}
                    </>
                  ) : x.error ? (
                    <span style={{ color: "#a33" }}>Could not answer ({x.error}). Your question is back in the box; press Ask to try again.</span>
                  ) : (
                    <span style={{ color: "#777" }}>Looking it up in the city&apos;s data...</span>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={endRef} />
        </div>
        {!thread.length && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            {EXAMPLES.map((e) => (
              <button key={e} onClick={() => ask(e)} disabled={busy} style={{ border: "1px solid #c9bfa6", background: "white", borderRadius: 16, padding: "6px 12px", cursor: "pointer", fontFamily: "inherit", fontSize: 14 }}>
                {e}
              </button>
            ))}
          </div>
        )}
        <form onSubmit={(ev) => { ev.preventDefault(); ask(draft); }} style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about a Bay Area city's data" maxLength={500} aria-label="Your question"
            style={{ flex: 1, padding: "10px 12px", borderRadius: 8, border: "1px solid #c9bfa6", fontSize: 16, fontFamily: "inherit" }} />
          <button type="submit" disabled={busy || !draft.trim()} style={{ padding: "10px 18px", borderRadius: 8, border: 0, background: "#222", color: "white", fontSize: 16, fontFamily: "inherit", cursor: "pointer", opacity: busy || !draft.trim() ? 0.5 : 1 }}>
            {busy ? "..." : "Ask"}
          </button>
        </form>
        {badge && (
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "#666", fontFamily: "ui-monospace, monospace" }}>
            Open model on Nebius: {badge.model} &middot; {(badge.latencyMs / 1000).toFixed(1)} s{badge.tokensPerSec ? ` · ${badge.tokensPerSec} tokens/s` : ""}
          </p>
        )}
      </section>

      <section style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>Recent questions</h2>
        {!turns.length && <p style={{ color: "#777" }}>None yet. Be the first.</p>}
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          {turns.map((t, i) => {
            const { body, link } = splitReply(t.reply);
            return (
              <li key={i} style={{ borderTop: "1px solid #e2dccb", paddingTop: 8 }}>
                <div style={{ fontSize: 12, color: "#777" }}>{t.channel === "linq" ? "By text" : "On the web"} &middot; {new Date(t.at).toLocaleString()}{t.latencyMs ? ` · ${(t.latencyMs / 1000).toFixed(1)} s` : ""}</div>
                <div><strong>{t.question}</strong></div>
                <div style={{ color: "#333" }}>{body} {link && <a href={link} target="_blank" rel="noreferrer">source</a>}</div>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
