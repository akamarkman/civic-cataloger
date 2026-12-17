import AskBox from "./ask-box";

export const dynamic = "force-dynamic";

/** The companion page for the text line: text START, ask on the web, recent questions. */
export default function Home() {
  const number = (process.env.LINQ_PHONE_NUMBER ?? "").replace(/[^\d+]/g, "");
  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: "28px 18px 48px" }}>
      <h1 style={{ fontSize: 34, margin: 0 }}>Civic Cataloger</h1>
      <p style={{ fontSize: 19, margin: "8px 0 18px", color: "#333" }}>
        Heard a claim about your city at a council meeting? Text a question and get the real number from the city&apos;s own public data, with the source.
      </p>
      {number ? (
        <a href={`sms:${number}?&body=START`} style={{ display: "block", textAlign: "center", background: "#1f6feb", color: "white", textDecoration: "none", fontSize: 22, padding: "16px 20px", borderRadius: 14, marginBottom: 6 }}>
          Text START to {number}
        </a>
      ) : (
        <div style={{ textAlign: "center", background: "#e6e1d3", color: "#555", fontSize: 18, padding: "14px 20px", borderRadius: 14, marginBottom: 6 }}>Text line opening soon. Ask below meanwhile.</div>
      )}
      <p style={{ fontSize: 13, color: "#666", margin: "0 0 22px", textAlign: "center" }}>
        Covers 34 San Francisco Bay Area cities and counties. We never store your phone number.
      </p>
      <AskBox />
      <footer style={{ marginTop: 32, fontSize: 14, color: "#555", borderTop: "1px solid #d8d0bd", paddingTop: 12 }}>
        <a href="/catalog">Browse the catalog</a> &middot; <a href="/benchmark">Benchmark</a> &middot; <a href="/api/health">Health</a> &middot; <a href="/api/turns">Recent turns (JSON)</a> &middot;{" "}
        <a href="https://github.com/akamarkman/civic-cataloger">Code</a>
      </footer>
    </main>
  );
}
