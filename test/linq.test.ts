import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { incomingText, isStop, verifySignature } from "../lib/linq";

const SECRET = "whsec_" + Buffer.from("test-signing-key-0123456789abcdef").toString("base64");

function sign(id: string, ts: number, body: string, secret = SECRET): string {
  const key = Buffer.from(secret.slice(6), "base64");
  return "v1," + createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
}

const received = {
  event_type: "message.received",
  event_id: "evt-1",
  data: {
    direction: "inbound",
    chat: { id: "chat-1", is_group: false },
    sender_handle: { handle: "+16505551234", is_me: false },
    parts: [{ type: "text", value: "How many street trees does San Francisco have?" }],
  },
};

describe("linq webhook signature", () => {
  const body = JSON.stringify(received);
  const now = 1_800_000_000;

  test("a correctly signed, fresh event passes", () => {
    expect(verifySignature(SECRET, body, { id: "msg_1", timestamp: String(now), signature: sign("msg_1", now, body) }, now)).toBe(true);
  });

  test("a changed body, wrong secret, or missing header fails", () => {
    const sig = sign("msg_1", now, body);
    expect(verifySignature(SECRET, body + " ", { id: "msg_1", timestamp: String(now), signature: sig }, now)).toBe(false);
    const other = "whsec_" + Buffer.from("another-key-entirely-000000000000").toString("base64");
    expect(verifySignature(other, body, { id: "msg_1", timestamp: String(now), signature: sig }, now)).toBe(false);
    expect(verifySignature(SECRET, body, { id: null, timestamp: String(now), signature: sig }, now)).toBe(false);
  });

  test("an event older than 5 minutes fails even with a good signature", () => {
    const old = now - 301;
    expect(verifySignature(SECRET, body, { id: "msg_1", timestamp: String(old), signature: sign("msg_1", old, body) }, now)).toBe(false);
  });

  test("any one of several space-separated signatures may match", () => {
    const sig = `v1,AAAA ${sign("msg_1", now, body)}`;
    expect(verifySignature(SECRET, body, { id: "msg_1", timestamp: String(now), signature: sig }, now)).toBe(true);
  });
});

describe("linq incoming text", () => {
  test("a one-to-one received text is answered", () => {
    expect(incomingText(received)).toEqual({
      eventId: "evt-1",
      chatId: "chat-1",
      sender: "+16505551234",
      text: "How many street trees does San Francisco have?",
    });
  });

  test("our own messages, group chats, other events and empty texts are ignored", () => {
    expect(incomingText({ ...received, event_type: "message.sent" })).toBeNull();
    expect(incomingText({ ...received, data: { ...received.data, sender_handle: { handle: "+1", is_me: true } } })).toBeNull();
    expect(incomingText({ ...received, data: { ...received.data, chat: { id: "c", is_group: true } } })).toBeNull();
    expect(incomingText({ ...received, data: { ...received.data, parts: [{ type: "media" }] } })).toBeNull();
  });

  test("STOP words are recognised, questions containing them are not", () => {
    expect(isStop("STOP")).toBe(true);
    expect(isStop(" unsubscribe. ")).toBe(true);
    expect(isStop("When do the bus routes stop running?")).toBe(false);
  });
});
