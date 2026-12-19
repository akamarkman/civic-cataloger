"use client";

import React, { useEffect, useMemo, useState } from "react";

interface Question { id: string; place: string; type: string; text: string; answer: "number" | "text" | "none"; unit?: string; why: string }
interface Truth { value: number | string; method: string; sources: string[]; computedAt?: string }
interface Score { questionId: string; accuracy: number; band: Band; note: string; truth: Truth }
type Band = "green" | "yellow" | "orange" | "red";
interface Run { id: number; assistant: string; setup: string; mean: number; answered: number; bands: Record<Band, number>; createdAt: string }
interface Draft { answer: string; cannotAnswer: boolean }

const TYPE_LABEL: Record<string, string> = {
  lookup: "Look-up", interpretation: "Interpretation", statistic: "Statistic", finding: "Finding data", trap: "Trick question",
};
const BAND: Record<Band, { label: string; color: string; meaning: string }> = {
  green: { label: "Exact", color: "#2d6a4f", meaning: "99-100%: effectively exact" },
  yellow: { label: "Close", color: "#9a7b0a", meaning: "90-98%: close, a small difference in filtering or rounding" },
  orange: { label: "Off", color: "#b5651d", meaning: "51-89%: a different definition or time window" },
  red: { label: "Wrong", color: "#a33", meaning: "50% or below, or an invented answer" },
};
const SETUPS = ["With Civic Cataloger", "Without Civic Cataloger", "Other tools"];
const STORE = "civic-benchmark-drafts";

const box: React.CSSProperties = { border: "1px solid #333", padding: "14px 16px", background: "#fbf9f2" };
const btn = (primary = false): React.CSSProperties => ({
  padding: "6px 12px", border: "1px solid #333", background: primary ? "#333" : "transparent", color: primary ? "#fff" : "#333",
  cursor: "pointer", fontFamily: "inherit", fontSize: 14,
});

export default function BenchmarkPage() {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [scores, setScores] = useState<Record<string, Score>>({});
  const [checking, setChecking] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [assistant, setAssistant] = useState("");
  const [setup, setSetup] = useState(SETUPS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/benchmark").then((r) => r.json()).then((b) => setQuestions(b.questions));
    fetch("/api/benchmark/runs").then((r) => r.json()).then((b) => setRuns(b.runs ?? []));
    try { setDrafts(JSON.parse(localStorage.getItem(STORE) ?? "{}")); } catch { /* fresh start */ }
  }, []);
  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(drafts)); }, [drafts]);

  const draft = (id: string): Draft => drafts[id] ?? { answer: "", cannotAnswer: false };
  const update = (id: string, d: Partial<Draft>) => {
    setDrafts((all) => ({ ...all, [id]: { ...draft(id), ...d } }));
    setScores(({ [id]: _gone, ...rest }) => rest);
  };
  const copy = (key: string, text: string) => { navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(null), 1500); };

  const check = async (q: Question) => {
    setChecking(q.id);
    const r = await fetch("/api/benchmark/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questionId: q.id, ...draft(q.id) }) });
    const body = await r.json();
    setChecking(null);
    if (body.error) setMessage(body.error);
    else setScores((s) => ({ ...s, [q.id]: body }));
  };

  const answeredCount = questions.filter((q) => draft(q.id).answer.trim() || draft(q.id).cannotAnswer).length;
  const summary = useMemo(() => {
    const list = Object.values(scores);
    const bands = { green: 0, yellow: 0, orange: 0, red: 0 } as Record<Band, number>;
    for (const s of list) bands[s.band] += 1;
    const mean = questions.length ? list.reduce((n, s) => n + s.accuracy, 0) / questions.length : 0;
    return { bands, mean: Math.round(mean * 10) / 10, checked: list.length };
  }, [scores, questions]);

  const submit = async () => {
    setSubmitting(true); setMessage(null);
    const answers = questions.map((q) => ({ questionId: q.id, ...draft(q.id) }));
    const r = await fetch("/api/benchmark/runs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ assistant, setup, answers }) });
    const body = await r.json();
    setSubmitting(false);
    if (body.error) return setMessage(body.error);
    const byId: Record<string, Score> = {};
    for (const s of body.scores as Score[]) byId[s.questionId] = s;
    setScores(byId);
    setMessage(`Added to the leaderboard: ${body.mean}% across all ${body.total} questions.`);
    fetch("/api/benchmark/runs").then((x) => x.json()).then((b) => setRuns(b.runs ?? []));
  };

  const allQuestions = questions.map((q, i) => `${i + 1}. ${q.text}`).join("\n");

  return (
    <main style={{ maxWidth: 1000, margin: "0 auto", padding: "32px 20px" }}>
      <p style={{ margin: 0, fontSize: 14 }}><a href="/">Civic Cataloger</a> / Benchmark</p>
      <h1 style={{ fontSize: 34, margin: "6px 0 0" }}>How well does your AI assistant know your city&apos;s data?</h1>
      <p style={{ color: "#444", maxWidth: 760 }}>
        {questions.length || 13} questions about real Bay Area open data. Ask them in your own assistant, paste its answers here, and see how close it got.
        The answer key is worked out live, straight from each city&apos;s data, so it is current to the last 15 minutes and you can check every figure yourself.
      </p>
      <p style={{ color: "#444", maxWidth: 760, fontSize: 14 }}>
        Civic Cataloger answers only from Bay Area cities&apos; public data. If the data isn&apos;t there, it says so instead of guessing.
      </p>

      <section style={{ ...box, margin: "18px 0" }}>
        <strong>Why this matters.</strong> When the City of San José tested Claude on its 311 data, the math was rarely the problem.
        Most wrong answers came from city knowledge the assistant didn&apos;t have: renamed services, partial years, test records, the city&apos;s own definitions.
        Adding those rules took accuracy from 89% to 98%. Civic Cataloger is built to hold that knowledge for every city. This benchmark measures the gap.
        <div style={{ marginTop: 10, fontSize: 14 }}>
          <strong>Best experiment:</strong> run it twice. Once with your assistant as it is, then again with Civic Cataloger connected (<a href="/catalog">connection steps</a>), and compare the two on the leaderboard.
        </div>
      </section>

      <h2 style={{ fontSize: 20, marginBottom: 6 }}>How to run it</h2>
      <ol style={{ marginTop: 0, fontSize: 15 }}>
        <li>Open your assistant. Use a <strong>new chat for each question</strong>, so earlier answers don&apos;t leak into later ones.</li>
        <li>Copy a question in exactly as written.</li>
        <li>Paste the assistant&apos;s answer below. Just the key figure or name is enough. If it said the data can&apos;t answer the question, tick the box instead.</li>
        <li>Check answers one at a time, or score the whole run and add it to the leaderboard.</li>
      </ol>
      <p style={{ fontSize: 14 }}>
        <button onClick={() => copy("all", allQuestions)} style={btn()}>{copied === "all" ? "Copied" : "Copy all questions"}</button>
        <span style={{ color: "#555", marginLeft: 10 }}>{answeredCount} of {questions.length} answered. Answers are kept in this browser until you score them.</span>
      </p>

      <ol style={{ listStyle: "none", padding: 0 }}>
        {questions.map((q, i) => {
          const d = draft(q.id);
          const s = scores[q.id];
          return (
            <li key={q.id} style={{ borderTop: "1px solid #333", padding: "14px 0" }}>
              <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 1, color: "#555" }}>
                {i + 1} · {q.place} · {TYPE_LABEL[q.type] ?? q.type}
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "4px 0 8px" }}>
                <strong style={{ fontSize: 17, flex: 1 }}>{q.text}</strong>
                <button onClick={() => copy(q.id, q.text)} style={btn()}>{copied === q.id ? "Copied" : "Copy"}</button>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <input value={d.answer} onChange={(e) => update(q.id, { answer: e.target.value })} placeholder={q.answer === "text" ? "Assistant's answer (a name)" : `Assistant's answer${q.unit ? ` (${q.unit})` : ""}`}
                  style={{ flex: "1 1 320px", padding: "7px 10px", border: "1px solid #333", fontFamily: "inherit", fontSize: 14, background: "#fff" }} />
                <label style={{ fontSize: 14 }}>
                  <input type="checkbox" checked={d.cannotAnswer} onChange={(e) => update(q.id, { cannotAnswer: e.target.checked })} /> It said the data can&apos;t answer this
                </label>
                <button onClick={() => check(q)} disabled={checking === q.id || !(d.answer.trim() || d.cannotAnswer)} style={btn(true)}>{checking === q.id ? "Checking..." : "Check"}</button>
              </div>
              {s && (
                <div style={{ marginTop: 10, fontSize: 14, borderLeft: `4px solid ${BAND[s.band].color}`, paddingLeft: 10 }}>
                  <span style={{ background: BAND[s.band].color, color: "#fff", padding: "1px 8px", marginRight: 8 }}>{BAND[s.band].label} · {s.accuracy}%</span>
                  Answer key: <strong>{String(s.truth.value)}</strong>{q.unit && typeof s.truth.value === "number" ? ` ${q.unit}` : ""}. {s.note !== "Matches." && s.note !== "Effectively exact." ? s.note : ""}
                  <div style={{ color: "#444", marginTop: 4 }}>How it was worked out: {s.truth.method}</div>
                  <div style={{ color: "#444" }}>What it tests: {q.why}</div>
                  <div style={{ marginTop: 2 }}>
                    {s.truth.sources.map((u, n) => <a key={u} href={u} target="_blank" rel="noreferrer" style={{ marginRight: 10 }}>Check it at the source{s.truth.sources.length > 1 ? ` (${n + 1})` : ""}</a>)}
                    {s.truth.computedAt && <span style={{ color: "#777" }}>Computed {new Date(s.truth.computedAt).toLocaleString()}</span>}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <section style={{ ...box, marginTop: 10 }}>
        <h2 style={{ fontSize: 20, margin: "0 0 6px" }}>Your score</h2>
        <p style={{ margin: "0 0 8px", fontSize: 15 }}>
          {summary.checked ? <><strong style={{ fontSize: 24 }}>{summary.mean}%</strong> mean accuracy over all {questions.length} questions (unanswered count as zero) · </> : "No answers checked yet. "}
          {(Object.keys(BAND) as Band[]).map((b) => <span key={b} title={BAND[b].meaning} style={{ marginRight: 10, color: BAND[b].color }}>{BAND[b].label}: {summary.bands[b]}</span>)}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input value={assistant} onChange={(e) => setAssistant(e.target.value)} placeholder="Assistant tested, e.g. Claude Opus 5.5" maxLength={80}
            style={{ flex: "1 1 260px", padding: "7px 10px", border: "1px solid #333", fontFamily: "inherit", fontSize: 14, background: "#fff" }} />
          <select value={setup} onChange={(e) => setSetup(e.target.value)} style={{ padding: "7px 8px", border: "1px solid #333", fontFamily: "inherit", fontSize: 14, background: "#fff" }}>
            {SETUPS.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button onClick={submit} disabled={submitting || !assistant.trim() || answeredCount === 0} style={btn(true)}>{submitting ? "Scoring..." : "Score my run and add it to the leaderboard"}</button>
        </div>
        {message && <p style={{ margin: "8px 0 0", fontSize: 14 }}>{message}</p>}
        <p style={{ margin: "8px 0 0", fontSize: 12, color: "#666" }}>Only the assistant name, setup and answers are saved. Don&apos;t put personal details in the name.</p>
      </section>

      <h2 style={{ fontSize: 20, marginTop: 28 }}>Leaderboard</h2>
      {runs.length === 0 ? <p>No runs yet. Be the first.</p> : (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "2px solid #333" }}>
              <th style={{ padding: "6px 4px" }}>#</th><th>Assistant</th><th>Setup</th><th>Accuracy</th><th>Exact / Close / Off / Wrong</th><th>Answered</th><th>Date</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r, i) => (
              <tr key={r.id} style={{ borderBottom: "1px dotted #999" }}>
                <td style={{ padding: "6px 4px" }}>{i + 1}</td>
                <td>{r.assistant}</td>
                <td>{r.setup}</td>
                <td><strong>{r.mean}%</strong></td>
                <td>{r.bands.green} / {r.bands.yellow} / {r.bands.orange} / {r.bands.red}</td>
                <td>{r.answered} of {questions.length || "?"}</td>
                <td>{new Date(r.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p style={{ fontSize: 13, color: "#555", marginTop: 18 }}>
        Scoring follows the City of San José&apos;s 311 MCP evaluation: accuracy = 100% minus the percentage difference from the answer key.
        City data changes as records arrive, so very recent counts can shift slightly between your run and the key.
      </p>
    </main>
  );
}
