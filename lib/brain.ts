/**
 * The answer brain: one function both doors call (the text line and the web box on the
 * companion page). An open model on Nebius Token Factory picks which read-only catalog tools
 * to run; the tools are the same ones the MCP server exposes, called in-process. The source
 * link in a reply is added here from the tool results, never written by the model, so a reply
 * cannot cite a link that does not exist.
 */
import { z } from "zod";
import { PLACES } from "./portals";
import type { Portal } from "./types";
import { downSources, outageReply } from "./outage";
import { withTimeout } from "./http";
import { registerTools } from "./tools";
import { contactLine, pickContact, placeNamedIn, takeNoDataTag, type Contact } from "./contacts";

type ToolHandler = (args: Record<string, unknown>) => Promise<{ content: { type: string; text: string }[]; isError?: boolean }>;
interface CollectedTool { description: string; schema: z.ZodType; handler: ToolHandler }

/** The tools the brain may use: reading only, and only the ones an answer needs. */
const BRAIN_TOOLS = ["search_datasets", "get_dataset", "query_dataset", "city_overview"] as const;

let collected: Map<string, CollectedTool> | undefined;

/** Registers the MCP tools on a stand-in server that only keeps their handlers. */
function tools(): Map<string, CollectedTool> {
  if (collected) return collected;
  const found = new Map<string, CollectedTool>();
  const stub = {
    registerTool(name: string, config: { description?: string; inputSchema: z.ZodType }, handler: ToolHandler) {
      found.set(name, { description: config.description ?? "", schema: config.inputSchema, handler });
    },
    registerPrompt() {},
    registerResource() {},
  };
  registerTools(stub as unknown as Parameters<typeof registerTools>[0], { canWrite: false, liveSearchMs: LIVE_SEARCH_MS });
  collected = found;
  return found;
}

export function toolDefinitions() {
  return BRAIN_TOOLS.map((name) => {
    const t = tools().get(name);
    if (!t) throw new Error(`Tool ${name} is not registered`);
    const parameters = z.toJSONSchema(t.schema, { io: "input" }) as Record<string, unknown>;
    delete parameters.$schema;
    return { type: "function" as const, function: { name, description: t.description, parameters } };
  });
}

export interface Turn { role: "user" | "assistant"; text: string }
export interface Source { title: string; url: string; requestUrl?: string; updatedAt?: string | null }
export interface ProgressEvent { step: string; label: string }
export interface BrainResult {
  reply: string;
  sources: Source[];
  city: string | null;
  model: string;
  latencyMs: number;
  modelMs: number;
  tokensPerSec: number | null;
  toolCalls: { name: string; args: Record<string, unknown>; ok: boolean; ms?: number }[];
  /** Set when the data could not answer and a checked contact fits: who to ask instead. */
  contact: Contact | null;
  /** Set when the city's data site was down and the reply says so instead of answering. */
  outage?: boolean;
}

const MAX_MODEL_CALLS = 5;
// The event's judges expect a reply within 15 s, so every answer is written by 12.5 s,
// leaving room for the network and the text line itself.
const DEADLINE_MS = 12500;
// How long a search waits for the cities' own search pages; the saved catalog covers the rest.
const LIVE_SEARCH_MS = 2000;
// A city lookup still running after this long is sent again, and the first answer wins.
const HEDGE_AFTER_MS = 3000;
const MAX_TOOL_RESULT = 6000;
export const MAX_REPLY = 320;

function systemPrompt(city: string | null): string {
  const today = new Date().toISOString().slice(0, 10);
  const places = PLACES.map((p) => `${p.key} (${p.name})`).join("; ");
  return `You are Civic Cataloger, answering questions about San Francisco Bay Area cities' open data by text message. Today is ${today}.

Places you can look up (pass the key): ${places}.
${city ? `The conversation so far is about: ${city}. Use it when the question names no place.` : "If the question names no place and none was discussed, ask which city in one short sentence."}

How to work: search_datasets to find the dataset, get_dataset only when you need column names, then query_dataset for the actual number (count_only for counts, group_by for "most common" on Socrata places). Category labels are the city's own words, not the question's (San Francisco 311 files potholes as service_name 'Street Defect' with service_subtype 'pavement_defect', not "pothole"; the same subtype under 'Sidewalk and Curb' is sidewalks; its open/closed field is status_description, not status; 'Street Defects' is the name used before June 2024, and its thousands of cases still marked Open are leftovers, so open potholes are service_name = 'Street Defect' AND service_subtype = 'pavement_defect' AND status_description = 'Open'): before filtering on a category or type field you have not seen values for, group_by that field once to see its real values, unless the question already uses what reads like the city's own label (a name such as 'Street and Sidewalk Cleaning', not an everyday word like 'pothole'): then filter on it directly with count_only, every period in the same turn. If a count comes back 0, read realValues and retry with the right label instead of answering 0. Use as few tool calls as possible, and when you need several lookups that do not depend on each other (for example two months to compare), ask for them together in one turn. For an average, total, minimum or maximum, use query_dataset with stats_field; never add up or average rows yourself. To count one category the question names (once you know its label), use count_only with that label in the filter, one lookup per period; use group_by only to find the most common value or to see the real labels, and over as short a period as possible, since grouping a large table over months is slow. Never guess a number: every number in your reply must come from a tool result in this conversation, read from a dataset lookup. Never estimate, round, or give a figure from memory or general knowledge, even if you think you know it. Finding a dataset is not an answer: only numbers a lookup returned count. If no lookup returned the number asked for, say you can't answer from the city's data; do not offer a guess, a range or a typical value.

How to reply: plain text, at most ${MAX_REPLY - 60} characters, the number first, then one short clause saying which dataset and what period, then what was counted: the filters you applied in plain words (for example "all pothole reports, open and closed" or "only open requests"), or "all records" if you applied none, so the reader can sanity-check the number. No links or URLs (they are added for you), no markdown, no lists. If the data cannot answer, say so in one sentence and name the closest dataset you found, then end the reply with the tag [[NO_DATA:topic:place]]. topic is the one that fits the question best: police (crime, safety, police services), streets (roads, potholes, sidewalks, street trees, street lights), planning (building, zoning, permits, housing), clerk (city council, mayor and other officials, their pay, meetings, city records), elections (voting, candidates, results), utilities (water, power, sewer, bills), parks (parks, recreation), traffic (live freeway or highway traffic conditions only), general (anything else). place is the place key the question is about, or leave it out. Never write a phone number, web address or department contact yourself: the right contact is added for you from a checked list.`;
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

interface Completion {
  choices: { message: ChatMessage; finish_reason: string }[];
  usage?: { completion_tokens?: number };
}

export interface ModelClient {
  model: string;
  complete(messages: ChatMessage[], withTools: boolean, timeoutMs: number): Promise<Completion>;
}

/** Nebius Token Factory, OpenAI-compatible chat completions. Key and model come from env. */
export function nebiusClient(modelId?: string): ModelClient {
  const key = process.env.NEBIUS_API_KEY;
  const model = modelId ?? process.env.NEBIUS_MODEL_ID;
  const base = process.env.NEBIUS_BASE_URL || "https://api.tokenfactory.nebius.com/v1";
  if (!key || !model) throw new Error("NEBIUS_API_KEY and NEBIUS_MODEL_ID must be set");
  return {
    model,
    async complete(messages, withTools, timeoutMs) {
      const started = Date.now();
      try {
        return await once(messages, withTools, timeoutMs);
      } catch (e) {
        // The service sometimes answers "worker overloaded" (529) or another 5xx/429 at once;
        // one quick retry fixes that, but only when it failed fast and time is left.
        const spent = Date.now() - started;
        if (!(e instanceof OverloadedError) || spent > 4000 || timeoutMs - spent < 2500) throw e;
        await new Promise((r) => setTimeout(r, 250));
        return await once(messages, withTools, timeoutMs - spent - 250);
      }
    },
  };

  async function once(messages: ChatMessage[], withTools: boolean, timeoutMs: number): Promise<Completion> {
    {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 1000));
      try {
        const response = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0,
            max_tokens: 600,
            ...(withTools ? { tools: toolDefinitions(), tool_choice: "auto" } : {}),
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const detail = `Nebius answered ${response.status}: ${(await response.text()).slice(0, 200)}`;
          throw response.status === 429 || response.status >= 500 ? new OverloadedError(detail) : new Error(detail);
        }
        return (await response.json()) as Completion;
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

class OverloadedError extends Error {}

/** True for the city-server failures worth one more try: timeouts, dropped connections, garbage replies, 5xx. */
export function isFlaky(text: string): boolean {
  return /not JSON|Request failed|HTTP 5\d\d|aborted|timed? ?out|took over|No answer within|ECONNRESET|fetch failed/i.test(text);
}

type ToolResult = Awaited<ReturnType<ToolHandler>>;

/**
 * Runs a city lookup; if it is still going after `hedgeAfterMs`, or fails in a way a retry can
 * fix, the same lookup is sent again and whichever good answer comes first is used. City
 * servers are erratic (the same San Francisco count took 1.6 s once and 18 s the next time).
 */
export function hedged(run: () => Promise<ToolResult>, hedgeAfterMs: number, budgetMs: number): Promise<ToolResult> {
  return new Promise((resolve) => {
    let settled = false;
    let second = false;
    let failures = 0;
    let firstFailure: ToolResult | null = null;
    const finish = (r: ToolResult) => {
      if (!settled) {
        settled = true;
        clearTimeout(hedgeTimer);
        clearTimeout(budgetTimer);
        resolve(r);
      }
    };
    const start = () => {
      run().then(
        (r) => {
          const flaky = r.isError && isFlaky(r.content.map((c) => c.text).join(" "));
          if (!flaky) return finish(r);
          fail(r);
        },
        (e) => fail({ content: [{ type: "text", text: `Error: ${(e as Error).message}` }], isError: true }),
      );
    };
    const fail = (r: ToolResult) => {
      failures++;
      firstFailure = firstFailure ?? r;
      if (!second) {
        launchSecond();
      } else if (failures >= 2) {
        finish(firstFailure);
      }
    };
    const launchSecond = () => {
      if (second || settled) return;
      second = true;
      start();
    };
    const hedgeTimer = setTimeout(launchSecond, hedgeAfterMs);
    const budgetTimer = setTimeout(
      () => finish({ content: [{ type: "text", text: `Error: The city's server took over ${Math.round(budgetMs / 1000)} s to answer this lookup.` }], isError: true }),
      budgetMs,
    );
    start();
  });
}

function placeLabel(key: unknown): string {
  if (typeof key !== "string" || !key) return "";
  const found = PLACES.find((p) => p.key === key);
  return found ? found.name.replace(/, CA$/, "") : key;
}

function progressForTool(name: string, args: Record<string, unknown>): ProgressEvent {
  const place = placeLabel(args.city);
  const query = typeof args.query === "string" && args.query.trim() ? args.query.trim().slice(0, 48) : "";
  if (name === "search_datasets") {
    const scope = place ? `${place} open data` : "Bay Area open data";
    return { step: "search", label: query ? `Searching ${scope} for "${query}"...` : `Searching ${scope}...` };
  }
  if (name === "city_overview") {
    return { step: "overview", label: place ? `Checking datasets for ${place}...` : "Checking city dataset list..." };
  }
  if (name === "get_dataset") {
    return { step: "schema", label: place ? `Reading ${place} dataset fields...` : "Reading dataset fields..." };
  }
  if (name === "query_dataset") {
    const scope = place ? `${place} records` : "live city records";
    return { step: "query", label: args.filter ? `Filtering and querying ${scope}...` : `Querying ${scope}...` };
  }
  return { step: "lookup", label: "Checking open data..." };
}

/** Pulls dataset links and last-updated dates out of a tool result, so the reply can cite what was actually read. */
export function sourcesFrom(name: string, result: unknown): Source[] {
  if (!result || typeof result !== "object") return [];
  const r = result as Record<string, unknown>;
  if (name === "query_dataset" && typeof r.sourceUrl === "string") {
    return [{
      title: String(r.title ?? "Dataset"),
      url: r.sourceUrl,
      requestUrl: typeof r.requestUrl === "string" ? r.requestUrl : undefined,
      updatedAt: typeof r.dataUpdatedAt === "string" && r.dataUpdatedAt.trim() ? r.dataUpdatedAt : null,
    }];
  }
  return [];
}

function clip(text: string, n: number): string {
  return text.length <= n ? text : `${text.slice(0, n)}... [cut, ${text.length} characters]`;
}

/** Removes links and markdown a model adds despite instructions; the real link is appended by code. */
export function cleanReply(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*`#]+/g, "")
    .replace(/(^|[^\w])_+|_+([^\w]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The reply as sent: the model's text, then (when the data could not answer) the checked
 * contact line, then the source link. The whole thing stays within MAX_REPLY; only the
 * model's text is shortened to make room.
 */
export function composeReply(answer: string, sources: Source[], contact: string = ""): string {
  const link = sources.length ? sources[sources.length - 1].url : "";
  const room = MAX_REPLY - (link ? link.length + 9 : 0) - (contact ? contact.length + 1 : 0);
  const body = answer.length > room ? `${answer.slice(0, room - 3).replace(/\s+\S*$/, "")}...` : answer;
  const withContact = contact ? `${body}\n${contact}` : body;
  return link ? `${withContact}\nSource: ${link}` : withContact;
}

/** The contact for a can't-answer reply: the city the question names, else the tag's, else the one looked up. */
export function contactFor(question: string, tag: { topic: string | null; place: string | null }, lookedUp: string | null): Contact | null {
  return pickContact(tag.topic, placeNamedIn(question) ?? tag.place ?? lookedUp);
}

/**
 * Answers one message. `history` is the conversation so far (already redacted), oldest first;
 * `city` the place it is about, if known.
 */
export async function answer(
  message: string,
  history: Turn[],
  city: string | null,
  client: ModelClient = nebiusClient(),
  onProgress?: (event: ProgressEvent) => void,
): Promise<BrainResult> {
  const started = Date.now();
  onProgress?.({ step: "start", label: "Understanding question & checking catalog..." });
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(city) },
    ...history.map((t) => ({ role: t.role, content: t.text }) as ChatMessage),
    { role: "user", content: message },
  ];
  const sources: Source[] = [];
  const toolCalls: BrainResult["toolCalls"] = [];
  let currentCity = city;
  let modelMs = 0;
  let outputTokens = 0;
  let finalText = "";
  const down: Portal[] = [];
  let gotData = false;

  for (let call = 0; call < MAX_MODEL_CALLS; call++) {
    const left = DEADLINE_MS - (Date.now() - started);
    const lastChance = call === MAX_MODEL_CALLS - 1 || left < 3500;
    if (lastChance) {
      messages.push({ role: "user", content: "Answer now in one short message from what the tools returned; no more tool calls." });
    }
    if (call > 0 && sources.length > 0) {
      onProgress?.({ step: "compose", label: "Checking numbers & writing cited answer..." });
    }
    const t0 = Date.now();
    const completion = await client.complete(messages, !lastChance, lastChance ? Math.max(left, 4000) : left);
    modelMs += Date.now() - t0;
    outputTokens += completion.usage?.completion_tokens ?? 0;
    const msg = completion.choices[0]?.message;
    if (!msg) break;
    const calls = msg.tool_calls ?? [];
    if (!calls.length || lastChance) {
      finalText = msg.content ?? "";
      break;
    }
    messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: calls });
    const results = await Promise.all(
      calls.map(async (c) => {
        let args: Record<string, unknown> = {};
        let output: string;
        let ok = false;
        const toolStarted = Date.now();
        try {
          args = JSON.parse(c.function.arguments || "{}");
          const tool = BRAIN_TOOLS.includes(c.function.name as (typeof BRAIN_TOOLS)[number]) ? tools().get(c.function.name) : undefined;
          if (!tool) throw new Error(`Unknown tool ${c.function.name}`);
          const parsed = tool.schema.parse(args) as Record<string, unknown>;
          onProgress?.(progressForTool(c.function.name, parsed));
          // A slow city server must not eat the time left to write the answer.
          const toolBudget = Math.max(DEADLINE_MS - (Date.now() - started) - 2500, 1500);
          const result =
            c.function.name === "search_datasets"
              ? await withTimeout(tool.handler(parsed), toolBudget, `The search took over ${Math.round(toolBudget / 1000)} s.`)
              : await hedged(() => tool.handler(parsed), HEDGE_AFTER_MS, toolBudget);
          output = result.content.map((x) => x.text).join("\n");
          ok = !result.isError;
          if (ok) {
            try {
              const found = sourcesFrom(c.function.name, JSON.parse(output));
              sources.push(...found);
              if (found.length && found[0].title) {
                onProgress?.({ step: "read", label: `Read ${found[0].title}` });
              }
            } catch {
              /* not JSON: no link to take */
            }
            if (typeof parsed.city === "string") currentCity = parsed.city;
          }
        } catch (e) {
          output = `Error: ${(e as Error).message}`;
        }
        down.push(...downSources(c.function.name, args, output, ok));
        if (ok && c.function.name === "query_dataset") gotData = true;
        toolCalls.push({ name: c.function.name, args, ok, ms: Date.now() - toolStarted });
        return { role: "tool" as const, tool_call_id: c.id, content: clip(output, MAX_TOOL_RESULT) };
      }),
    );
    messages.push(...results);
  }

  // The city's site was down and no numbers came back: say so plainly instead of the model's guess.
  if (down.length && !gotData) {
    return {
      reply: outageReply(down),
      contact: null,
      sources: [],
      city: currentCity,
      model: client.model,
      latencyMs: Date.now() - started,
      modelMs,
      tokensPerSec: modelMs > 0 && outputTokens > 0 ? Math.round((outputTokens / modelMs) * 1000) : null,
      toolCalls,
      outage: true,
    };
  }
  const tag = takeNoDataTag(finalText);
  const cleaned = cleanReply(tag.text) || "Sorry, I could not work that out in time. Try naming the city and the topic, e.g. \"street trees in San Francisco\".";
  const contact = tag.noData ? contactFor(message, tag, currentCity) : null;
  return {
    reply: composeReply(cleaned, sources, contact ? contactLine(contact) : ""),
    contact,
    sources,
    city: currentCity,
    model: client.model,
    latencyMs: Date.now() - started,
    modelMs,
    tokensPerSec: modelMs > 0 && outputTokens > 0 ? Math.round((outputTokens / modelMs) * 1000) : null,
    toolCalls,
  };
}
