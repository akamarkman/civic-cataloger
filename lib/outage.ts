/**
 * Spotting a city data site that is down, so the reply can say plainly that the problem is on
 * the city's side and not Civic Cataloger's. (From an outage on 2026-12-19, when the company
 * hosting Oakland's and San Francisco's data returned "Site Currently Unavailable" to everyone
 * and users saw only a vague "couldn't find it".)
 */
import { getPortal, sourcesFor } from "./portals";
import type { Portal } from "./types";

/** Errors that mean the city's server failed or never answered: 5xx, timeouts, dropped connections. */
const OUTAGE = /HTTP 5\d\d|Request failed|fetch failed|took over|No answer within|aborted|ECONNRESET|ETIMEDOUT|ENOTFOUND|ECONNREFUSED|Site Currently Unavailable/i;

export function isOutageText(text: string): boolean {
  return OUTAGE.test(text);
}

function portalsFor(key: unknown): Portal[] {
  if (typeof key !== "string" || !key) return [];
  try {
    return sourcesFor(key);
  } catch {
    return [];
  }
}

/**
 * The city sources a tool call found down. A failed lookup names its place in `args.city`; a
 * city search that succeeded overall lists the portals that did not answer in `errors`. A search
 * across every city is ignored: one unrelated portal being down says nothing about the question.
 */
export function downSources(tool: string, args: Record<string, unknown>, output: string, ok: boolean): Portal[] {
  if (!ok) return isOutageText(output) ? portalsFor(args.city) : [];
  if (tool !== "search_datasets" || typeof args.city !== "string") return [];
  try {
    const body = JSON.parse(output) as { errors?: { city: string; error: string }[] };
    return (body.errors ?? []).filter((e) => isOutageText(e.error)).flatMap((e) => {
      try {
        return [getPortal(e.city)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function placeName(p: Portal): string {
  return p.name.replace(/\s*\(.*\)$/, "").replace(/,\s*[A-Z]{2}$/, "");
}

function host(p: Portal): string {
  try {
    return new URL(p.homepage).host;
  } catch {
    return p.homepage;
  }
}

function possessive(name: string): string {
  return name.endsWith("s") ? `${name}'` : `${name}'s`;
}

/** The reply when the data could not be reached because the city's site is down. */
export function outageReply(down: Portal[]): string {
  const unique = [...new Map(down.map((p) => [host(p), p])).values()];
  const names = [...new Set(unique.map((p) => possessive(placeName(p))))];
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  const hosts = unique.map(host).join(", ");
  const verb = unique.length === 1 ? "site isn't" : "sites aren't";
  return `${who} open data ${verb} responding right now (${hosts}), so I can't look this up. The problem is on the city's data site, not Civic Cataloger. Please try again later.`;
}
