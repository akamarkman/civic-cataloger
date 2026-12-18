process.env.PGLITE_DIR = "memory";
import { describe, expect, it } from "vitest";
import {
  buildSubscribeTextCommand,
  cancelAllSubscriptions,
  formatDigestForText,
  handleLinqSubscriptionCommand,
  listDueLinqSubscriptions,
  listSubscriptions,
  markSubscriptionSent,
  parseTextSubscriptionCommand,
  upsertSubscription,
} from "../lib/subscriptions";

describe("parseTextSubscriptionCommand", () => {
  it("parses full one-line shortcuts and partial commands", () => {
    expect(parseTextSubscriptionCommand("SUBSCRIBE SF potholes weekly")).toEqual({
      action: "subscribe",
      city: "san-francisco",
      topic: "potholes",
      cadence: "weekly",
    });
    expect(parseTextSubscriptionCommand("subscribe oakland dumping daily")).toEqual({
      action: "subscribe",
      city: "oakland",
      topic: "illegal-dumping",
      cadence: "daily",
    });
    expect(parseTextSubscriptionCommand("SUBSCRIBE earthquakes daily")).toEqual({
      action: "subscribe",
      city: "bay-area",
      topic: "earthquakes",
      cadence: "daily",
    });
    expect(parseTextSubscriptionCommand("subscribe san jose street cleaning")).toEqual({
      action: "subscribe",
      city: "san-jose",
      topic: "street-cleaning",
      cadence: null,
    });
    expect(parseTextSubscriptionCommand("Subscribe hazard alerts")).toEqual({
      action: "subscribe",
      city: "bay-area",
      topic: null,
      cadence: null,
      hazardMenu: true,
    });
  });

  it("handles list, unsubscribe, menu triggers, and ignores normal questions", () => {
    expect(parseTextSubscriptionCommand("ALERTS")).toEqual({ action: "list" });
    expect(parseTextSubscriptionCommand("my subscriptions")).toEqual({ action: "list" });
    expect(parseTextSubscriptionCommand("ALERTS OFF")).toEqual({ action: "unsubscribe" });
    expect(parseTextSubscriptionCommand("PAUSE ALERTS")).toEqual({ action: "unsubscribe" });
    expect(parseTextSubscriptionCommand("UNSUBSCRIBE")).toEqual({ action: "unsubscribe" });
    expect(parseTextSubscriptionCommand("SUBSCRIBE")).toEqual({ action: "help" });
    expect(parseTextSubscriptionCommand("SUBSCRIBE alerts")).toEqual({ action: "help" });
    expect(parseTextSubscriptionCommand("How many open potholes does SF have?")).toBeNull();
  });

  it("builds short subscribe text commands and formats digests cleanly", () => {
    expect(buildSubscribeTextCommand("san-francisco", "potholes", "weekly")).toBe("SUBSCRIBE SF potholes weekly");
    expect(buildSubscribeTextCommand("bay-area", "earthquakes", "daily")).toBe("SUBSCRIBE earthquakes daily");
    const msg = formatDigestForText(
      {
        city: "san-francisco",
        cityName: "San Francisco",
        topic: "potholes",
        topicLabel: "Potholes & road damage",
        cadence: "weekly",
        live311: true,
        headline: "42 new pothole reports in San Francisco",
        periodLabel: "Last 7 days",
        breakdown: [{ label: "pavement_defect", count: 42 }],
        sourceTitle: "SF 311",
        sourceUrl: "https://data.sfgov.org/d/vw6y-z8j6",
        dataAsOf: null,
      },
      "Subscribed (weekly) to San Francisco — Potholes & road damage.",
    );
    expect(msg).toContain("42 new pothole reports");
    expect(msg).toContain("Source: https://data.sfgov.org/d/vw6y-z8j6");
    expect(msg).toContain("ALERTS OFF");
  });
});

describe("interactive iMessage subscription menu", () => {
  it("walks topic -> city -> cadence and lets normal questions escape cleanly", async () => {
    const sub = `test-menu-${Date.now()}`;
    const step1 = await handleLinqSubscriptionCommand(sub, "chat_menu", "SUBSCRIBE");
    expect(step1).toContain("1. Potholes & road damage");
    expect(step1).toContain("9. Bay Area earthquakes (USGS)");

    const step2 = await handleLinqSubscriptionCommand(sub, "chat_menu", "1");
    expect(step2).toContain("which city?");
    expect(step2).toContain("1. San Francisco (live 311)");

    const step3 = await handleLinqSubscriptionCommand(sub, "chat_menu", "2");
    expect(step3).toContain("Oakland — Potholes & road damage");
    expect(step3).toContain("1. Daily");
    expect(step3).toContain("2. Weekly");

    // Asking a normal question exits the menu cleanly instead of trapping the user
    const escaped = await handleLinqSubscriptionCommand(sub, "chat_menu", "How many street trees does SF have?");
    expect(escaped).toBeNull();
  });

  it("handles Subscribe hazard alerts -> hazard 1/2 -> cadence menu", async () => {
    const sub = `test-hazard-${Date.now()}`;
    const step1 = await handleLinqSubscriptionCommand(sub, "chat_haz", "Subscribe hazard alerts");
    expect(step1).toContain("1. Bay Area earthquakes (USGS)");
    expect(step1).toContain("2. Storm, wind & flood alerts (NWS)");

    const step2 = await handleLinqSubscriptionCommand(sub, "chat_haz", "1");
    expect(step2).toContain("Bay Area earthquakes (USGS)");
    expect(step2).toContain("1. Daily");
  });
});

describe("linq subscription persistence & due queries", () => {
  it("stores chat_id, finds due subscriptions, marks sent, and cancels all", async () => {
    const subId = `test-linq-${Date.now()}`;
    const saved = await upsertSubscription(subId, "linq", "san-francisco", "potholes", "daily", "chat_abc123");
    expect(saved.city).toBe("san-francisco");

    const dueBefore = await listDueLinqSubscriptions();
    expect(dueBefore.some((d) => d.id === saved.id && d.chatId === "chat_abc123")).toBe(true);

    await markSubscriptionSent(saved.id);
    const dueAfter = await listDueLinqSubscriptions();
    expect(dueAfter.some((d) => d.id === saved.id)).toBe(false);

    const cancelled = await cancelAllSubscriptions(subId);
    expect(cancelled).toBe(1);
    expect(await listSubscriptions(subId)).toHaveLength(0);
  });
});
