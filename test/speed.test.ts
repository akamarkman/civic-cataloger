import { describe, expect, test } from "vitest";
import { hedged, isFlaky } from "@/lib/brain";
import { cellNumber, summarize } from "@/lib/tools";

type R = { content: { type: string; text: string }[]; isError?: boolean };
const ok = (text: string): R => ({ content: [{ type: "text", text }] });
const err = (text: string): R => ({ content: [{ type: "text", text: `Error: ${text}` }], isError: true });
const after = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

describe("statistics worked out in code", () => {
  test("city cells become numbers; blanks and words are skipped", () => {
    expect(cellNumber("91")).toBe(91);
    expect(cellNumber(" 1,204.5 ")).toBe(1204.5);
    expect(cellNumber(7)).toBe(7);
    expect(cellNumber("")).toBeNull();
    expect(cellNumber("N/A")).toBeNull();
  });
  test("count, average, min, max and sum, rounded to 2 decimals", () => {
    expect(summarize(["91", "96", "88", "", "n/a"])).toEqual({ count: 3, average: 91.67, min: 88, max: 96, sum: 275, skipped: 2 });
    expect(summarize([])).toEqual({ count: 0, average: null, min: null, max: null, sum: null, skipped: 0 });
  });
});

describe("resending slow or broken city lookups", () => {
  test("a fast good answer is used and no second request is sent", async () => {
    let calls = 0;
    const r = await hedged(() => { calls++; return after(10, ok("1")); }, 100, 1000);
    expect(r.content[0].text).toBe("1");
    await after(150, null);
    expect(calls).toBe(1);
  });
  test("a stalled lookup is sent again and the first good answer wins", async () => {
    let calls = 0;
    const t0 = Date.now();
    const r = await hedged(() => (++calls === 1 ? after(2000, ok("slow")) : after(20, ok("fast"))), 100, 3000);
    expect(r.content[0].text).toBe("fast");
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  test("a garbage reply is retried at once", async () => {
    let calls = 0;
    const r = await hedged(() => (++calls === 1 ? Promise.resolve(err("Response was not JSON: <html>")) : after(10, ok("good"))), 5000, 3000);
    expect(r.content[0].text).toBe("good");
    expect(calls).toBe(2);
  });
  test("a real error (wrong field) is returned without a retry", async () => {
    let calls = 0;
    const r = await hedged(() => { calls++; return Promise.resolve(err("No such column: foo")); }, 5000, 3000);
    expect(r.isError).toBe(true);
    expect(calls).toBe(1);
  });
  test("when both tries fail the first failure is reported; a hung lookup stops at the budget", async () => {
    const both = await hedged(() => Promise.resolve(err("HTTP 503: busy")), 5000, 3000);
    expect(both.content[0].text).toContain("503");
    const t0 = Date.now();
    const hung = await hedged(() => new Promise<R>(() => {}), 50, 300);
    expect(hung.isError).toBe(true);
    expect(Date.now() - t0).toBeLessThan(600);
  });
  test("flaky failures are told apart from real ones", () => {
    expect(isFlaky("Error: Request failed: fetch failed")).toBe(true);
    expect(isFlaky("Error: HTTP 504: gateway")).toBe(true);
    expect(isFlaky("Error: HTTP 400: bad query")).toBe(false);
  });
});
