import { beforeAll, describe, expect, test } from "vitest";
import { MAX_REPLY } from "@/lib/brain";
import { PLACES } from "@/lib/portals";
import { noDataCityReply, replyTo } from "@/lib/reply";
import { UNLISTED_CITIES, unlistedCityIn } from "@/lib/unlisted-cities";

beforeAll(() => {
  process.env.PGLITE_DIR = "memory";
  process.env.SENDER_HASH_SECRET = "test-secret-1234567890";
});

describe("cities with no public data", () => {
  test("none of them is a covered place, and every one sits in a county we cover", () => {
    const covered = new Set(PLACES.map((p) => p.key));
    const coveredNames = new Set(PLACES.map((p) => p.name.replace(/,.*$/, "").toLowerCase()));
    for (const c of UNLISTED_CITIES) {
      expect(coveredNames.has(c.name.toLowerCase())).toBe(false);
      expect(covered.has(c.county)).toBe(true);
    }
    expect(UNLISTED_CITIES.length).toBe(73);
  });

  test("every checked contact has a dialable phone and an official page", () => {
    for (const c of UNLISTED_CITIES) {
      for (const contact of [c.general, c.police].filter(Boolean)) {
        expect(contact!.phone).toMatch(/^\d{3}-\d{3}-\d{4}$/);
        expect(contact!.url).toMatch(/^https:\/\//);
        expect(contact!.source).toMatch(/^https:\/\//);
      }
    }
  });

  test("Concord, the question that started this, gets the reason, the city's line and the county", () => {
    const r = noDataCityReply("How many potholes were reported in Concord last year?")!;
    expect(r.text).toContain("Concord doesn't publish its city data online");
    expect(r.text).toContain("Concord City Hall: 925-671-3430");
    expect(r.text).toContain("Contra Costa County");
    expect(r.text.length).toBeLessThan(MAX_REPLY);
  });

  test("police questions get the police line when the city lists one, other topics never do", () => {
    expect(noDataCityReply("crime stats for concord")!.contact!.phone).toBe("925-671-3333");
    expect(noDataCityReply("San Rafael potholes")!.text).toContain("San Rafael's city hall is the place to ask.");
    expect(noDataCityReply("How many burglaries in San Rafael?")!.contact!.phone).toBe("415-485-3000");
  });

  test("a city with no checked number gets none, never an invented one", () => {
    const r = noDataCityReply("street trees in Sunnyvale")!;
    expect(r.contact).toBeNull();
    expect(r.text).toContain("Sunnyvale's city hall is the place to ask.");
    expect(r.text).not.toMatch(/\d{3}-\d{4}/);
  });

  test("covered places still go to the real lookup", () => {
    for (const q of [
      "potholes in Palo Alto",
      "Santa Clara County restaurant inspections",
      "San Mateo County parks",
      "How many trees in SF?",
      "Concord or Oakland, which has more 311 calls?",
      "Napa wineries",
      "Alameda County crime",
    ]) {
      expect(noDataCityReply(q)).toBeNull();
    }
  });

  test("names inside covered names are told apart", () => {
    expect(noDataCityReply("East Palo Alto evictions")!.text).toContain("East Palo Alto");
    expect(noDataCityReply("South San Francisco permits")!.text).toContain("South San Francisco");
    expect(unlistedCityIn("Los Altos Hills roads")!.city.name).toBe("Los Altos Hills");
    expect(unlistedCityIn("st helena water")!.city.name).toBe("St. Helena");
  });

  test("names that are also ordinary words only count when capitalised; two cities pick none", () => {
    expect(unlistedCityIn("did ross say windsor knots")).toBeNull();
    expect(unlistedCityIn("Windsor road repairs")!.city.name).toBe("Windsor");
    expect(unlistedCityIn("Concord and Walnut Creek")).toBeNull();
  });

  test("the reply is sent without a lookup and saved like any other", async () => {
    const started = Date.now();
    const r = await replyTo("u_test_concord", "web", "What about Concord?");
    expect(Date.now() - started).toBeLessThan(5000);
    expect(r.brain).toBeNull();
    expect(r.contact?.name).toBe("Concord City Hall");
    expect(r.reply).toContain("Contra Costa County");
  });
});
