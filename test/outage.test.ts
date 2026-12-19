import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { answer, type ModelClient } from "@/lib/brain";
import { downSources, isOutageText, outageReply } from "@/lib/outage";
import { getPortal } from "@/lib/portals";

beforeAll(() => {
  process.env.PGLITE_DIR = "memory";
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function scripted(steps: { content?: string; tool?: { name: string; args: Record<string, unknown> } }[]): ModelClient {
  let i = 0;
  return {
    model: "test/scripted",
    async complete() {
      const s = steps[Math.min(i++, steps.length - 1)];
      const message = s.tool
        ? { role: "assistant" as const, content: null, tool_calls: [{ id: `c${i}`, type: "function" as const, function: { name: s.tool.name, arguments: JSON.stringify(s.tool.args) } }] }
        : { role: "assistant" as const, content: s.content ?? "" };
      return { choices: [{ message, finish_reason: "stop" }], usage: { completion_tokens: 20 } };
    },
  };
}

const UNAVAILABLE = "<html><title>Site Currently Unavailable</title>This site is currently unavailable.</html>";

describe("spotting a city site that is down", () => {
  test("server errors and timeouts count; a bad filter does not", () => {
    expect(isOutageText("Error: HTTP 503: <!DOCTYPE html>")).toBe(true);
    expect(isOutageText("Error: The city's server took over 9 s to answer this lookup.")).toBe(true);
    expect(isOutageText("Error: Request failed: fetch failed")).toBe(true);
    expect(isOutageText("Error: HTTP 400: No such column: foo")).toBe(false);
    expect(isOutageText("Error: HTTP 404: dataset not found")).toBe(false);
  });

  test("a failed lookup names its place; a search across all cities is ignored", () => {
    expect(downSources("query_dataset", { city: "oakland" }, "Error: HTTP 503: x", false).map((p) => p.city)).toContain("oakland");
    expect(downSources("query_dataset", { city: "oakland" }, "Error: HTTP 400: bad filter", false)).toEqual([]);
    const allCities = JSON.stringify({ liveMatches: [], catalogMatches: [], errors: [{ city: "oakland", error: "HTTP 503: x" }] });
    expect(downSources("search_datasets", { query: "potholes" }, allCities, true)).toEqual([]);
    expect(downSources("search_datasets", { query: "potholes", city: "oakland" }, allCities, true).map((p) => p.city)).toEqual(["oakland"]);
  });

  test("the reply names the city and its site and says it is not our fault", () => {
    const text = outageReply([getPortal("oakland")]);
    expect(text).toContain("Oakland's open data site isn't responding");
    expect(text).toContain("data.oaklandca.gov");
    expect(text).toContain("not Civic Cataloger");
  });
});

describe("answering while a city site is down", () => {
  test("the user gets the outage message, not the model's guess", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(UNAVAILABLE, { status: 503, headers: { "content-type": "text/html" } })));
    const client = scripted([
      { tool: { name: "query_dataset", args: { city: "oakland", id: "quth-gb8e", limit: 1 } } },
      { content: "I couldn't find any data about that." },
    ]);
    const result = await answer("How many 311 requests did Oakland get this year?", [], null, client);
    expect(result.outage).toBe(true);
    expect(result.reply).toContain("data.oaklandca.gov");
    expect(result.reply).toContain("not Civic Cataloger");
    expect(result.reply).not.toContain("couldn't find");
  }, 30000);
});
