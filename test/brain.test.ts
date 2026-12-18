import { beforeAll, describe, expect, test } from "vitest";
import { answer, cleanReply, composeReply, MAX_REPLY, sourcesFrom, toolDefinitions, type ModelClient, type ProgressEvent } from "@/lib/brain";
import { hashSender, recentTurns, redact } from "@/lib/conversations";
import { GREETING, replyTo } from "@/lib/reply";
import { cancelSubscription, detectSubscriptionSuggestion, listSubscriptions, upsertSubscription } from "@/lib/subscriptions";

beforeAll(() => {
  process.env.PGLITE_DIR = "memory";
  process.env.SENDER_HASH_SECRET = "test-secret-1234567890";
});

/** A scripted model: returns the given messages in order, recording what it was sent. */
function scripted(steps: { content?: string; tool?: { name: string; args: Record<string, unknown> } }[]): ModelClient & { seen: unknown[][] } {
  const seen: unknown[][] = [];
  let i = 0;
  return {
    model: "test/scripted",
    seen,
    async complete(messages) {
      seen.push(JSON.parse(JSON.stringify(messages)));
      const s = steps[Math.min(i++, steps.length - 1)];
      const message = s.tool
        ? { role: "assistant" as const, content: null, tool_calls: [{ id: `c${i}`, type: "function" as const, function: { name: s.tool.name, arguments: JSON.stringify(s.tool.args) } }] }
        : { role: "assistant" as const, content: s.content ?? "" };
      return { choices: [{ message, finish_reason: "stop" }], usage: { completion_tokens: 20 } };
    },
  };
}

describe("tool definitions", () => {
  test("the brain gets exactly the four read-only tools, each with a JSON schema", () => {
    const defs = toolDefinitions();
    expect(defs.map((d) => d.function.name)).toEqual(["search_datasets", "get_dataset", "query_dataset", "city_overview"]);
    for (const d of defs) expect((d.function.parameters as { type: string }).type).toBe("object");
  });
});

describe("reply text", () => {
  test("links and markdown the model writes are removed", () => {
    expect(cleanReply("**144,734** trees, see [DataSF](https://data.sf.gov/x) https://evil.example")).toBe("144,734 trees, see DataSF");
  });
  test("the source link is added by code and the reply stays within the limit", () => {
    const reply = composeReply("x ".repeat(400), [{ title: "Trees", url: "https://data.sf.gov/d/tkzw-k3nq" }]);
    expect(reply.endsWith("Source: https://data.sf.gov/d/tkzw-k3nq")).toBe(true);
    expect(reply.length).toBeLessThanOrEqual(MAX_REPLY);
  });
  test("sourcesFrom preserves dataset last-updated date when present", () => {
    const found = sourcesFrom("query_dataset", {
      title: "Street Tree List",
      sourceUrl: "https://data.sfgov.org/d/tkzw-k3nq",
      dataUpdatedAt: "2026-12-16T08:00:00.000Z",
    });
    expect(found).toEqual([{
      title: "Street Tree List",
      url: "https://data.sfgov.org/d/tkzw-k3nq",
      requestUrl: undefined,
      updatedAt: "2026-12-16T08:00:00.000Z",
    }]);
  });
});

describe("privacy", () => {
  test("phone numbers and emails are blanked; years and counts are kept", () => {
    expect(redact("text me at +1 (650) 555-1234 or a.b@x.org about 2025 and 144734 trees")).toBe("text me at [phone] or [email] about 2025 and 144734 trees");
  });
  test("a sender hash is stable, prefixed, and does not contain the number", () => {
    const a = hashSender("+16505551234", "linq");
    expect(a).toMatch(/^u_[0-9a-f]{24}$/);
    expect(hashSender("+1 650-555-1234", "linq")).toBe(a);
    expect(hashSender("alice@example.com", "linq")).not.toBe(hashSender("bob@example.com", "linq"));
    expect(hashSender("Alice@Example.com", "linq")).toBe(hashSender("alice@example.com", "linq"));
    expect(a).not.toContain("6505551234");
  });
});

describe("answer loop", () => {
  test("an unknown tool is reported to the model, and the final text is returned", async () => {
    const model = scripted([{ tool: { name: "harvest_portal", args: { city: "palo-alto" } } }, { content: "I could not find that." }]);
    const result = await answer("anything", [], null, model);
    expect(result.reply).toBe("I could not find that.");
    expect(result.toolCalls).toEqual([{ name: "harvest_portal", args: { city: "palo-alto" }, ok: false, ms: expect.any(Number) }]);
    const toolMessage = (model.seen[1] as { role: string; content: string }[]).find((m) => m.role === "tool");
    expect(toolMessage?.content).toContain("Unknown tool");
  });
  test("the loop stops calling tools after the last allowed call", async () => {
    const model = scripted([{ tool: { name: "nope", args: {} } }]);
    const result = await answer("anything", [], null, model);
    expect(model.seen.length).toBe(5);
    expect(result.toolCalls.length).toBe(4);
  });
  test("onProgress receives real lookup progress events", async () => {
    const seen: ProgressEvent[] = [];
    const model = scripted([{ content: "San Francisco has 144,734 street trees." }]);
    const result = await answer("How many street trees?", [], "san-francisco", model, (e) => seen.push(e));
    expect(result.reply).toContain("144,734");
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen[0].step).toBe("start");
  });
});

describe("conversations", () => {
  test("START greets and nothing is stored; recent turns are empty", async () => {
    const r = await replyTo(hashSender("+16505550000", "linq"), "linq", "START");
    expect(r.reply).toBe(GREETING);
    expect(await recentTurns()).toEqual([]);
  });
});

describe("311 subscriptions", () => {
  test("detects 311, earthquake, weather-alert, and digest topics with zero AI calls", () => {
    expect(detectSubscriptionSuggestion("How many potholes in Oakland?", null)).toEqual({
      topic: "potholes",
      topicLabel: "Potholes & road damage",
      suggestedCity: "oakland",
    });
    expect(detectSubscriptionSuggestion("How many abandoned vehicles in Berkeley?", null)).toEqual({
      topic: "abandoned-vehicles",
      topicLabel: "Abandoned vehicles & parking",
      suggestedCity: "berkeley",
    });
    expect(detectSubscriptionSuggestion("Any graffiti or encampments in SF?", null)?.topic).toBe("encampments");
    expect(detectSubscriptionSuggestion("Are there clogged storm drains in Oakland?", null)?.topic).toBe("storm-drains");
    expect(detectSubscriptionSuggestion("How many streetlights out in Berkeley?", null)?.topic).toBe("streetlights-trees");
    expect(detectSubscriptionSuggestion("Any recent earthquakes in the Bay Area?", null)?.topic).toBe("earthquakes");
    expect(detectSubscriptionSuggestion("Is there a power outage or storm alert?", null)?.topic).toBe("weather-alerts");
    expect(detectSubscriptionSuggestion("I want a weekly street cleaning alert", null)).toEqual({
      topic: "street-cleaning",
      topicLabel: "Street & sidewalk cleaning",
      suggestedCity: null,
    });
    expect(detectSubscriptionSuggestion("How many street trees does San Francisco have?", "san-francisco")).toBeNull();
  });

  test("saves, updates, lists, and cancels subscriptions", async () => {
    const sub = hashSender("sub-test-session", "web");
    const created = await upsertSubscription(sub, "web", "oakland", "illegal-dumping", "weekly");
    expect(created.city).toBe("oakland");
    expect(created.live311).toBe(true);
    const updated = await upsertSubscription(sub, "web", "oakland", "illegal-dumping", "daily");
    expect(updated.cadence).toBe("daily");
    const active = await listSubscriptions(sub);
    expect(active.length).toBe(1);
    await cancelSubscription(sub, created.id);
    expect(await listSubscriptions(sub)).toEqual([]);
  });
});
