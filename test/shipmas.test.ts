import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { countTexter, eventPersonId } from "@/lib/shipmas";

describe("event user counting", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("hashes the way the event's own example does", () => {
    const expected = createHmac("sha256", "msk_test").update("proj-1:linq:+14155550100").digest("hex").slice(0, 24);
    expect(eventPersonId("msk_test", "proj-1", "linq", "+14155550100")).toBe(`u_${expected}`);
  });

  it("sends a hashed id, never the phone number", async () => {
    vi.stubEnv("MS_PROJECT_ID", "proj-1");
    vi.stubEnv("MS_INGEST_KEY", "msk_test");
    const calls: [string, RequestInit][] = [];
    await countTexter("+1 (415) 555-0100", (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response("{}");
    }) as unknown as typeof fetch);
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0];
    expect(url).toBe("https://app.merryshipmas.com/api/v1/public/users");
    expect((init.headers as Record<string, string>)["x-ms-ingest-key"]).toBe("msk_test");
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({ project_id: "proj-1", channel: "linq", hashed_person_id: eventPersonId("msk_test", "proj-1", "linq", "+14155550100") });
    expect(init.body).not.toContain("4155550100");
  });

  it("does nothing when not set up, and never throws", async () => {
    const fetchSpy = vi.fn();
    await countTexter("+14155550100", fetchSpy as unknown as typeof fetch);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.stubEnv("MS_PROJECT_ID", "proj-1");
    vi.stubEnv("MS_INGEST_KEY", "msk_test");
    await expect(countTexter("+14155550100", (async () => { throw new Error("down"); }) as unknown as typeof fetch)).resolves.toBeUndefined();
  });
});
