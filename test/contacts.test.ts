import { beforeAll, describe, expect, test } from "vitest";
import { answer, composeReply, MAX_REPLY, type ModelClient } from "@/lib/brain";
import { CONTACTS, contactLine, pickContact, placeNamedIn, takeNoDataTag } from "@/lib/contacts";
import { GREETING } from "@/lib/reply";

beforeAll(() => {
  process.env.PGLITE_DIR = "memory";
  process.env.SENDER_HASH_SECRET = "test-secret-1234567890";
});

/** A model that answers straight away with the given text, recording the system prompt. */
function saying(content: string): ModelClient & { system: string } {
  const client = {
    model: "test/scripted",
    system: "",
    async complete(messages: { role: string; content: string | null }[]) {
      client.system = messages[0]?.content ?? "";
      return { choices: [{ message: { role: "assistant" as const, content }, finish_reason: "stop" }], usage: { completion_tokens: 10 } };
    },
  };
  return client;
}

const OFFICIAL = /^https:\/\/(www\.)?(paloalto\.gov|sf\.gov|sanfranciscopolice\.org|sfpublicworks\.org|sfplanning\.org|sfpuc\.gov|311\.sanjoseca\.gov|sanjoseca\.gov|sjpd\.org|511\.org)\//;

describe("contact list", () => {
  test("every entry has a name, a dialable phone, and an official page and source", () => {
    for (const [place, list] of Object.entries(CONTACTS)) {
      expect(list.general, `${place} needs a general line`).toBeTruthy();
      for (const c of Object.values(list)) {
        expect(c!.name.length).toBeGreaterThan(3);
        expect(c!.phone).toMatch(/^(311|\(\d{3}\) \d{3}-\d{4}|\d{3}-\d{3}-\d{4})/);
        expect(c!.url).toMatch(OFFICIAL);
        expect(c!.source).toMatch(OFFICIAL);
      }
    }
  });
  test("the department is picked when listed, else the city's general line", () => {
    expect(pickContact("police", "palo-alto")?.phone).toBe("(650) 329-2413");
    expect(pickContact("streets", "san-jose")?.name).toBe("San Jose 311");
    expect(pickContact("elections", "palo-alto")?.name).toBe("Palo Alto City Clerk");
    expect(pickContact("elections", "san-francisco")?.name).toBe("SF Department of Elections");
    expect(pickContact("nonsense", "san-francisco")?.name).toBe("SF 311");
    expect(pickContact(null, "palo-alto-portal")?.name).toBe("Palo Alto City Hall");
  });
  test("traffic goes to 511 anywhere; places not in the list get nothing", () => {
    expect(pickContact("traffic", null)?.phone).toBe("511");
    expect(pickContact("police", "oakland")).toBeNull();
    expect(pickContact("police", null)).toBeNull();
  });
  test("a question naming one listed city picks it; two or none pick nothing", () => {
    expect(placeNamedIn("What is the mayor's salary in Palo Alto?")).toBe("palo-alto");
    expect(placeNamedIn("potholes in SF")).toBe("san-francisco");
    expect(placeNamedIn("San José council")).toBe("san-jose");
    expect(placeNamedIn("Palo Alto or San Jose?")).toBeNull();
    expect(placeNamedIn("Is the 101 backed up?")).toBeNull();
  });
  test("the hidden tag is found and removed, with topic and place", () => {
    expect(takeNoDataTag("No salary data here. [[NO_DATA:clerk:palo-alto]]")).toEqual({ text: "No salary data here.", noData: true, topic: "clerk", place: "palo-alto" });
    expect(takeNoDataTag("Nothing. [[NO_DATA:traffic]]")).toEqual({ text: "Nothing.", noData: true, topic: "traffic", place: null });
    expect(takeNoDataTag("144,734 street trees.").noData).toBe(false);
  });
});

describe("can't-answer replies", () => {
  test("the reply gets the checked contact line, never the tag", async () => {
    const r = await answer("What is the mayor's salary in Palo Alto?", [], null, saying("Palo Alto's open data has no salary figures. [[NO_DATA:clerk]]"));
    expect(r.reply).toBe("Palo Alto's open data has no salary figures.\nFor this, try Palo Alto City Clerk: (650) 329-2571.");
    expect(r.contact?.url).toBe("https://www.paloalto.gov/Departments/City-Clerk");
  });
  test("freeway traffic points to 511", async () => {
    const r = await answer("Is the 101 backed up right now?", [], null, saying("City open data has no live freeway traffic. [[NO_DATA:traffic]]"));
    expect(r.reply).toContain("511");
    expect(r.reply).not.toContain("[[");
  });
  test("a place not in the list gets just the can't-answer sentence", async () => {
    const r = await answer("Who will win the next Oakland council election?", [], null, saying("The data can't predict elections. [[NO_DATA:elections:oakland]]"));
    expect(r.reply).toBe("The data can't predict elections.");
    expect(r.contact).toBeNull();
  });
  test("a normal answer gets no contact", async () => {
    const r = await answer("How many street trees does San Francisco have?", [], null, saying("San Francisco has 144,734 street trees."));
    expect(r.contact).toBeNull();
    expect(r.reply).toBe("San Francisco has 144,734 street trees.");
  });
  test("contact line and source link both fit within the text limit", () => {
    const contact = contactLine(pickContact("clerk", "san-francisco")!);
    const reply = composeReply("word ".repeat(100), [{ title: "x", url: "https://data.sfgov.org/d/abcd-efgh" }], contact);
    expect(reply.length).toBeLessThanOrEqual(MAX_REPLY);
    expect(reply).toContain(contact);
    expect(reply.endsWith("Source: https://data.sfgov.org/d/abcd-efgh")).toBe(true);
  });
});

describe("honesty rules", () => {
  test("the model is told numbers come only from lookups and never to write contacts", async () => {
    const model = saying("ok");
    await answer("anything", [], null, model);
    expect(model.system).toContain("must come from a tool result");
    expect(model.system).toContain("Never estimate, round, or give a figure from memory or general knowledge");
    expect(model.system).toContain("If the data cannot answer, say so in one sentence");
    expect(model.system).toContain("Never write a phone number, web address or department contact yourself");
  });
  test("the START greeting says it won't guess and fits in one text", () => {
    expect(GREETING).toContain("or say so if the data doesn't have it");
    expect(GREETING.length).toBeLessThanOrEqual(MAX_REPLY);
  });
});
