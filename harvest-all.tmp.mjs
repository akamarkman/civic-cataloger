import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
const base = "https://civic-cataloger.vercel.app";
const places = process.argv.slice(2);
const connect = async () => { const c = new Client({ name: "harvest", version: "0" }); await c.connect(new StreamableHTTPClientTransport(new URL(`${base}/api/mcp/${process.env.CATALOG_WRITE_SECRET}`))); return c; };
let c = await connect();
for (const place of places) {
  let rounds = 0, failures = 0;
  while (rounds < 80) {
    rounds++;
    try {
      const r = await c.callTool({ name: "harvest_portal", arguments: { city: place } });
      const txt = r.content[0]?.text ?? "";
      if (r.isError) throw new Error(txt.slice(0, 200));
      const body = JSON.parse(txt);
      const parts = body.sources ?? [body];
      console.log(new Date().toISOString().slice(11, 19), place, "round", rounds, parts.map((p) => `${p.city}:${p.harvested}/${p.total ?? "?"}${p.done ? " done" : ""}`).join(" "));
      if (body.done) break;
    } catch (e) {
      failures++;
      console.log(place, "ERROR", String(e.message ?? e).slice(0, 200));
      if (failures >= 4) { console.log(place, "GAVE UP"); break; }
      try { c = await connect(); } catch {}
    }
  }
}
console.log("ALL DONE");
