"use client";

import React, { useEffect, useMemo, useState } from "react";
import { BayAreaLogo } from "../bay-logo";

interface Question {
  id: string;
  place: string;
  type: string;
  text: string;
  answer: "number" | "text" | "none";
  unit?: string;
  why: string;
}

interface Truth {
  value: number | string;
  method: string;
  sources: string[];
  computedAt?: string;
}

interface Score {
  questionId: string;
  accuracy: number;
  band: Band;
  note: string;
  truth: Truth;
}

type Band = "green" | "yellow" | "orange" | "red";

interface Run {
  id: number;
  assistant: string;
  setup: string;
  mean: number;
  answered: number;
  bands: Record<Band, number>;
  createdAt: string;
}

interface Draft {
  answer: string;
  cannotAnswer: boolean;
}

const TYPE_LABEL: Record<string, string> = {
  lookup: "Look-up",
  interpretation: "Interpretation",
  statistic: "Statistic",
  finding: "Finding data",
  trap: "Trick question",
};

const BAND: Record<Band, { label: string; color: string; bg: string; meaning: string }> = {
  green: {
    label: "Exact",
    color: "#1B6B54",
    bg: "#DDF0E7",
    meaning: "99–100%: effectively exact",
  },
  yellow: {
    label: "Close",
    color: "#7A5C2E",
    bg: "#F5ECDC",
    meaning: "90–98%: close, a small difference in filtering or rounding",
  },
  orange: {
    label: "Off",
    color: "#9A4A24",
    bg: "#F8E5D8",
    meaning: "51–89%: a different definition or time window",
  },
  red: {
    label: "Wrong",
    color: "#9B332C",
    bg: "#F8DFDD",
    meaning: "50% or below, or an invented answer",
  },
};

const SETUPS = ["With Civic Cataloger", "Without Civic Cataloger", "Other tools"];
const STORE = "civic-benchmark-drafts";

export default function BenchmarkClient({
  phoneNumber,
  displayPhone,
}: {
  phoneNumber: string;
  displayPhone: string;
}) {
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
    fetch("/api/benchmark")
      .then((r) => r.json())
      .then((b) => setQuestions(b.questions ?? []))
      .catch(() => {
        /* keep empty state */
      });
    fetch("/api/benchmark/runs")
      .then((r) => r.json())
      .then((b) => setRuns(b.runs ?? []))
      .catch(() => {
        /* keep empty state */
      });
    try {
      setDrafts(JSON.parse(localStorage.getItem(STORE) ?? "{}"));
    } catch {
      /* fresh start */
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(drafts));
    } catch {
      /* ignore storage errors */
    }
  }, [drafts]);

  const draft = (id: string): Draft => drafts[id] ?? { answer: "", cannotAnswer: false };

  const update = (id: string, d: Partial<Draft>) => {
    setDrafts((all) => ({ ...all, [id]: { ...draft(id), ...d } }));
    setScores(({ [id]: _gone, ...rest }) => rest);
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  const check = async (q: Question) => {
    setChecking(q.id);
    setMessage(null);
    try {
      const r = await fetch("/api/benchmark/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, ...draft(q.id) }),
      });
      const body = await r.json();
      if (body.error) setMessage(body.error);
      else setScores((s) => ({ ...s, [q.id]: body }));
    } catch {
      setMessage("Could not check that answer right now. Try again in a moment.");
    } finally {
      setChecking(null);
    }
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
    setSubmitting(true);
    setMessage(null);
    try {
      const answers = questions.map((q) => ({ questionId: q.id, ...draft(q.id) }));
      const r = await fetch("/api/benchmark/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assistant, setup, answers }),
      });
      const body = await r.json();
      if (body.error) {
        setMessage(body.error);
        return;
      }
      const byId: Record<string, Score> = {};
      for (const s of body.scores as Score[]) byId[s.questionId] = s;
      setScores(byId);
      setMessage(`Added to the leaderboard: ${body.mean}% across all ${body.total} questions.`);
      fetch("/api/benchmark/runs")
        .then((x) => x.json())
        .then((b) => setRuns(b.runs ?? []))
        .catch(() => {
          /* ignore */
        });
    } catch {
      setMessage("Could not submit run right now. Try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  };

  const allQuestions = questions.map((q, i) => `${i + 1}. ${q.text}`).join("\n");
  const smsHref = phoneNumber ? `sms:${phoneNumber}?&body=START` : undefined;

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
            <a href="/catalog">Catalog</a>
            <a href="/benchmark" className="cc-nav-active" aria-current="page">
              Accuracy
            </a>
          </nav>

          <div className="cc-header-actions">
            {smsHref && (
              <a href={smsHref} className="cc-header-phone-pill cc-desktop-only">
                Text {displayPhone}
              </a>
            )}
            <div className="cc-mobile-inline-nav">
              <a href="/">Home</a>
              <a href="/catalog">Catalog</a>
            </div>
          </div>
        </div>
      </header>

      {/* ---------- Hero Band ---------- */}
      <section className="acc-hero-band">
        <div className="acc-inner">
          <h1 className="acc-h1">Test your own AI assistant on real Bay Area city data</h1>
          <p className="acc-sub">
            Ask these {questions.length || 13} questions in ChatGPT, Claude, Gemini, or any AI you
            use &mdash; then paste its answers below to grade them against each city&apos;s live
            public records (refreshed every 15 minutes).
          </p>
          <p className="acc-honesty">
            Answer keys come only from Bay Area cities&apos; public data. Civic Cataloger says when
            the data isn&apos;t there instead of guessing.
          </p>
          <div className="acc-hero-actions">
            <a href="#questions" className="cc-btn-green">
              Start testing your AI ({questions.length || 13} questions)
            </a>
            <a href="#leaderboard" className="cc-btn-outline">
              See community leaderboard
            </a>
          </div>
        </div>
      </section>

      {/* ---------- Main Body ---------- */}
      <main className="acc-main">
        {/* How to Test Your AI + Why Test */}
        <section className="acc-context-grid">
          <div className="acc-card acc-context-card">
            <h2 className="acc-h3">How to test your AI</h2>
            <ol className="acc-steps-list">
              <li>
                <span className="acc-step-dot">1</span>
                <span>
                  Open your AI (ChatGPT, Claude, Gemini, etc.). Start a{" "}
                  <strong>new chat for each question</strong> so earlier answers don&apos;t leak in.
                </span>
              </li>
              <li>
                <span className="acc-step-dot">2</span>
                <span>Copy a question below and ask your AI exactly as written.</span>
              </li>
              <li>
                <span className="acc-step-dot">3</span>
                <span>
                  Paste just your AI&apos;s key number or name below, or tick the box if it said the
                  data can&apos;t answer.
                </span>
              </li>
              <li>
                <span className="acc-step-dot">4</span>
                <span>
                  Click <strong>Check</strong> to grade against the city&apos;s live portal, or
                  score your full run at the bottom.
                </span>
              </li>
            </ol>
          </div>

          <div className="acc-card acc-context-card">
            <h2 className="acc-h3">Why test your AI on local data?</h2>
            <p>
              When the City of San Jos&eacute; tested Claude on its 311 data, the math was rarely the
              problem. Most wrong answers came from local knowledge the assistant didn&apos;t have:
              renamed services, partial years, test records, and city-specific definitions.
            </p>
            <p>
              Adding those rules raised accuracy from <strong>89% to 98%</strong>. Civic Cataloger
              holds that city knowledge for 34 Bay Area places.
            </p>
            <p className="acc-context-tip">
              <strong>Try a before &amp; after:</strong> test your AI once on its own, then again
              with Civic Cataloger connected (<a href="/catalog">connection steps</a>), and compare
              both scores on the leaderboard below.
            </p>
          </div>
        </section>

        {/* Questions List */}
        <section id="questions" className="acc-questions-section">
          <div className="acc-q-header">
            <div>
              <h2 className="acc-h2">{questions.length || 13} Questions to Ask Your AI</h2>
              <p className="acc-card-sub">
                {answeredCount} of {questions.length || 13} pasted &middot; saved automatically in
                this browser
              </p>
            </div>
            <button
              type="button"
              className="cc-btn-outline"
              onClick={() => void copy("all", allQuestions)}
              disabled={questions.length === 0}
            >
              {copied === "all" ? "Copied all questions" : "Copy all questions"}
            </button>
          </div>

          <ol className="acc-q-list">
            {questions.map((q, i) => {
              const d = draft(q.id);
              const s = scores[q.id];
              const canCheck = Boolean(d.answer.trim() || d.cannotAnswer);

              return (
                <li key={q.id} className="acc-card acc-q-card">
                  <div className="acc-q-top">
                    <div className="acc-q-meta">
                      <span className="acc-q-num">{i + 1}</span>
                      <span className="acc-q-place">{q.place}</span>
                      <span className="acc-q-type">{TYPE_LABEL[q.type] ?? q.type}</span>
                    </div>
                    <button
                      type="button"
                      className="acc-copy-btn"
                      onClick={() => void copy(q.id, q.text)}
                    >
                      {copied === q.id ? "Copied" : "Copy question"}
                    </button>
                  </div>

                  <div className="acc-q-text">{q.text}</div>

                  <div className="acc-q-controls">
                    <input
                      className="cc-input acc-q-input"
                      value={d.answer}
                      onChange={(e) => update(q.id, { answer: e.target.value })}
                      placeholder={
                        q.answer === "text"
                          ? "Paste your AI's answer (a name)"
                          : `Paste your AI's answer${q.unit ? ` (${q.unit})` : ""}`
                      }
                      aria-label={`Your AI's answer for question ${i + 1}`}
                    />
                    <button
                      type="button"
                      className="cc-btn-accent acc-check-btn"
                      onClick={() => void check(q)}
                      disabled={checking === q.id || !canCheck}
                    >
                      {checking === q.id ? "Checking..." : "Check"}
                    </button>
                  </div>

                  <label className="acc-cant-label">
                    <input
                      type="checkbox"
                      checked={d.cannotAnswer}
                      onChange={(e) => update(q.id, { cannotAnswer: e.target.checked })}
                    />
                    <span>My AI said the data can&apos;t answer this</span>
                  </label>

                  {s && (
                    <div
                      className="acc-result"
                      style={{ borderLeftColor: BAND[s.band].color }}
                    >
                      <div className="acc-result-top">
                        <span
                          className="acc-band-pill"
                          style={{ background: BAND[s.band].bg, color: BAND[s.band].color }}
                        >
                          {BAND[s.band].label} &middot; {s.accuracy}%
                        </span>
                        <span className="acc-key-line">
                          Answer key:{" "}
                          <strong>
                            {String(s.truth.value)}
                            {q.unit && typeof s.truth.value === "number" ? ` ${q.unit}` : ""}
                          </strong>
                          {s.note !== "Matches." && s.note !== "Effectively exact."
                            ? ` — ${s.note}`
                            : ""}
                        </span>
                      </div>
                      <p className="acc-result-detail">
                        <strong>How it was worked out:</strong> {s.truth.method}
                      </p>
                      <p className="acc-result-detail">
                        <strong>What it tests:</strong> {q.why}
                      </p>
                      <div className="acc-result-foot">
                        {s.truth.sources.map((u, n) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer">
                            Check it at the source
                            {s.truth.sources.length > 1 ? ` (${n + 1})` : ""} ↗
                          </a>
                        ))}
                        {s.truth.computedAt && (
                          <span>Computed {new Date(s.truth.computedAt).toLocaleString()}</span>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {/* Score & Submit Run */}
        <section className="acc-card acc-submit-card">
          <h2 className="acc-h2">Your AI&apos;s score</h2>
          <div className="acc-score-summary">
            {summary.checked ? (
              <div className="acc-score-big">
                <strong>{summary.mean}%</strong> mean accuracy across all {questions.length}{" "}
                questions <span>(unanswered count as zero)</span>
              </div>
            ) : (
              <div className="acc-score-none">
                Check answers one by one above, or submit all your pasted answers at once below.
              </div>
            )}
            <div className="acc-band-totals">
              {(Object.keys(BAND) as Band[]).map((b) => (
                <span
                  key={b}
                  className="acc-band-chip"
                  title={BAND[b].meaning}
                  style={{ background: BAND[b].bg, color: BAND[b].color }}
                >
                  {BAND[b].label}: {summary.bands[b]}
                </span>
              ))}
            </div>
          </div>

          <div className="acc-submit-row">
            <input
              className="cc-input acc-submit-input"
              value={assistant}
              onChange={(e) => setAssistant(e.target.value)}
              placeholder="Which AI did you test? e.g. ChatGPT, Claude, Gemini"
              maxLength={80}
              aria-label="Assistant tested"
            />
            <select
              className="acc-submit-select"
              value={setup}
              onChange={(e) => setSetup(e.target.value)}
              aria-label="Test setup"
            >
              {SETUPS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button
              type="button"
              className="cc-btn-green acc-submit-btn"
              onClick={() => void submit()}
              disabled={submitting || !assistant.trim() || answeredCount === 0}
            >
              {submitting ? "Scoring..." : "Score run & add to leaderboard"}
            </button>
          </div>

          {message && <p className="acc-submit-msg">{message}</p>}
          <p className="acc-submit-note">
            Only the AI name, setup, and answers are saved. Don&apos;t put personal details in the
            name.
          </p>
        </section>

        {/* Community Leaderboard */}
        <section id="leaderboard" className="acc-card acc-board-card">
          <div className="acc-card-head">
            <div>
              <h2 className="acc-h2">Community Leaderboard</h2>
              <p className="acc-card-sub">
                How different AI assistants scored when tested against the cities&apos; own live
                records across all {questions.length || 13} questions.
              </p>
            </div>
            <a href="#questions" className="acc-jump-link">
              Test your AI ↑
            </a>
          </div>

          {runs.length === 0 ? (
            <p className="acc-empty">
              No runs submitted yet. Test your AI above and add the first score.
            </p>
          ) : (
            <>
              <div className="acc-table-wrap cc-desktop-only-block">
                <table className="acc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Assistant</th>
                      <th>Setup</th>
                      <th>Accuracy</th>
                      <th>Exact / Close / Off / Wrong</th>
                      <th>Answered</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r, i) => {
                      const isCivic = r.setup.toLowerCase().includes("with civic cataloger");
                      return (
                        <tr key={r.id}>
                          <td className="acc-rank">{i + 1}</td>
                          <td className="acc-assistant">{r.assistant}</td>
                          <td>
                            <span className={isCivic ? "acc-setup-pill civic" : "acc-setup-pill"}>
                              {r.setup}
                            </span>
                          </td>
                          <td>
                            <span className="acc-score-val">{r.mean}%</span>
                          </td>
                          <td className="acc-bands-cell">
                            <span style={{ color: BAND.green.color }}>{r.bands.green}</span>
                            {" / "}
                            <span style={{ color: BAND.yellow.color }}>{r.bands.yellow}</span>
                            {" / "}
                            <span style={{ color: BAND.orange.color }}>{r.bands.orange}</span>
                            {" / "}
                            <span style={{ color: BAND.red.color }}>{r.bands.red}</span>
                          </td>
                          <td>
                            {r.answered} of {questions.length || "?"}
                          </td>
                          <td className="acc-date">{new Date(r.createdAt).toLocaleDateString()}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="acc-mobile-board cc-mobile-only-block">
                {runs.map((r, i) => {
                  const isCivic = r.setup.toLowerCase().includes("with civic cataloger");
                  return (
                    <li key={r.id} className="acc-mobile-run">
                      <div className="acc-mobile-run-top">
                        <div>
                          <span className="acc-rank">#{i + 1}</span>{" "}
                          <span className="acc-assistant">{r.assistant}</span>
                        </div>
                        <span className="acc-score-val">{r.mean}%</span>
                      </div>
                      <div className="acc-mobile-run-meta">
                        <span className={isCivic ? "acc-setup-pill civic" : "acc-setup-pill"}>
                          {r.setup}
                        </span>
                        <span>
                          {r.answered}/{questions.length || "?"} answered
                        </span>
                        <span>{new Date(r.createdAt).toLocaleDateString()}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <p className="acc-method-note">
          Scoring follows the City of San Jos&eacute;&apos;s 311 MCP evaluation: accuracy equals
          100% minus the percentage difference from the live answer key. Because city portals update
          continuously, very recent counts can shift slightly between your run and the key.
        </p>
      </main>

      <footer className="cc-slate-footer">
        34 Bay Area cities &amp; counties &middot; 10,722 official datasets &middot;{" "}
        <a href="/">Ask by text</a> &middot; <a href="/catalog">Browse catalog</a>
      </footer>
    </div>
  );
}
