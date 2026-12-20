# Civic Cataloger: check a city number by text

**Merry Shipmas 2026 entry, Linq challenge "One Text Away"** (add-ons: Nebius, Shelled AI).

Heard a number at a city council meeting and want to check it? Text the question. Civic Cataloger looks it up in the city's own open data and texts back the real number, what was counted, and a link to the source. No app, no account.

**Try it now**

1. Text **START** to **(415) 825-1345** (iMessage or SMS).
2. Ask: *How many street trees does San Francisco have?*
3. Follow up: *How many open pothole reports?* (it remembers the city)
4. No iPhone? Ask the same thing in the box on **https://civic-cataloger.vercel.app**.

It covers **34 Bay Area cities, counties and the region, and 10,722 public datasets** from four different city portal systems (Socrata, CKAN, ArcGIS, Junar). If the data cannot answer, it says so and gives the right city phone number instead of guessing.

| Ask on the web, same brain as the text line | The catalog behind it |
|---|---|
| ![A real answer with its source link, the date the city last updated the data, and the response time](docs/screenshots/answer.png) | ![The catalog: 10,722 datasets across 34 places, with plain-English guides and quality notes](docs/screenshots/catalog.png) |

![Home page: "Heard a number at city hall? Check it by text." with the Text START button and a web box](docs/screenshots/home.png)

## What it does

- **Answers by text** with a real number from a live query of the city's data, the filters it used ("all records counted", "status Open"), the source link, and the dataset's last-updated date. Replies arrive in under 15 seconds; most take 3 to 8.
- **Never makes up a number.** Every figure comes from a lookup. When the data has no answer, the reply says so and ends with a checked official contact (for example Palo Alto City Clerk), picked by code from a list copied from the cities' own websites, never written by the AI.
- **Alerts by text:** text SUBSCRIBE to get daily 311 updates (potholes, graffiti, dumping and more) or earthquake and weather warnings for a city; ALERTS OFF stops them.
- **A catalog that grows every night.** Behind the answers is a permanent catalog of every dataset: what the city published, what we measured (row counts, empty columns, staleness), and plain-English guides written by AI, each kept apart. A nightly job describes the next best datasets.
- **Works inside Claude too.** The same catalog is an MCP server: in Claude, Settings > Connectors > Add custom connector > `https://civic-cataloger.vercel.app/api/mcp` (read-only). Then ask Claude about any Bay Area city's data.

## Linq requirements, and where each is met

| Requirement | Where it is met | Checked by |
|---|---|---|
| Working Linq number | (415) 825-1345, webhook at `app/api/linq/route.ts` | Live: text START |
| Companion page, no sign-in, one-tap Text START near the top | `https://civic-cataloger.vercel.app`, `sms:+14158251345?&body=START` link in `app/ask-box.tsx` | Live page |
| Health check `GET /api/health` | `app/api/health/route.ts` (database, model and text line status) | [/api/health](https://civic-cataloger.vercel.app/api/health) |
| Last 5 turns, phones and emails blanked `GET /api/turns` | `app/api/turns/route.ts`, blanking in `redact()` in `lib/conversations.ts` (applied before anything is saved) | `test/brain.test.ts` "phone numbers and emails are blanked", [/api/turns](https://civic-cataloger.vercel.app/api/turns) |
| Web box answering like the text line `POST /api/brain` | `app/api/brain/route.ts`; text line and web box share one reply function, `replyTo()` in `lib/reply.ts` | `test/brain.test.ts` |
| Every incoming text verified as from Linq (`whsec_` secret, `webhook-id` / `-timestamp` / `-signature`, older than 5 minutes rejected) | `verifySignature()` in `lib/linq.ts` | `test/linq.test.ts` "linq webhook signature" (4 cases) |
| Our own outgoing echoes and group chats ignored | `incomingText()` in `lib/linq.ts` | `test/linq.test.ts` "our own messages, group chats ... are ignored" |
| A text Linq delivers twice is answered once | `firstDelivery()` in `app/api/linq/route.ts` (event id stored once) | Live |
| Real work, not an echo: looks up, counts, calculates | Live queries on four portal types (`lib/adapters/`), averages and totals worked out in code (`lib/brain.ts`) | `test/speed.test.ts`, [accuracy benchmark](https://civic-cataloger.vercel.app/benchmark) (13 questions, scored live) |
| Each reply under 15 seconds | 12.5 s answer budget, per-lookup cutoffs, stalled lookups resent, one retry when the model is overloaded | `test/speed.test.ts`; measured on 18 real questions: none over 12 s |
| Phone numbers never stored or logged | Each texter becomes a keyed hash (`hashSender()` in `lib/conversations.ts`) | `test/brain.test.ts` "a sender hash ... does not contain the number" |
| Real users counted without exposing numbers (HMAC-SHA256, `channel: "linq"`) | `countTexter()` in `lib/shipmas.ts`, plus the event `/u.js` tag in `app/layout.tsx` | `test/shipmas.test.ts` "sends a hashed id, never the phone number" |
| STOP stops replies | `isStop()` in `lib/linq.ts` | `test/linq.test.ts` "STOP words are recognised" |

## Add-ons

- **Nebius.** Every answer is written by the open model `deepseek-ai/DeepSeek-V4.1-Flash-1017-fast` on Nebius Token Factory (`api.tokenfactory.nebius.com`, set in `lib/brain.ts`). We picked it by grading models side by side on our 13 benchmark questions (about 10 of 13 right, median 5 s). The web box shows the model and response time on every answer.
- **Shelled AI.** Shelled's agent fixed our benchmark scorer so "down 5.1%" counts as -5.1, with a test, and fixed the catalog page's Copy button. Both are live. Commit [`4b77613`](https://github.com/akamarkman/civic-cataloger/commit/4b776130246faa629799ca81d2370a740a5d2c84).

## Versions and the feedback behind them

Seven versions shipped during the week; the full list is in [CHANGELOG.md](CHANGELOG.md). Short form:

| Version | What changed | Why |
|---|---|---|
| v1 (Dec 17) | Ask any of 34 Bay Area places on the web, get the number with its source; 10,722 datasets under one search; Nebius model | First release |
| v2 (Dec 17) | Live progress steps instead of a silent wait; the city's last-updated date beside every answer; **the text line goes live** | Peer review by @lu403369069lu: "the 'Looking up' state sat silent ... add progress steps; also surface the dataset's last-updated date" |
| v3 (Dec 17) | Every answer says what was counted (the filters, such as "status Open", or "all records counted"); San Francisco's pothole category named exactly; clearer headline; real-user counting | Peer review by @plucky-koala: wants "a one-line note on what a count includes (e.g. open vs. all reports)" |
| v4 (Dec 18) | Text SUBSCRIBE for 311 and hazard alerts; home page rebuilt around texting and then simplified | Peer review by @arabella: "too much text" |
| v5 (Dec 18) | Says upfront it answers only from city data; never invents a number; names the right city contact when it can't answer; every answer under 15 s (slowest was 25 s, 3 of 18 failed; now none over 12 s) | Our own testing: some answers were slow (Palo Alto up to 25 s) and the model could fill gaps from memory |
| v6 (Dec 18) | Home page rebuilt around "Heard a number at city hall? Check it by text." for all ages; catalog page redesigned | Our use case: checking claims at council meetings |
| v7 (Dec 19) | Instant live progress spinner, timer and sticky status line in embedded views (`Querying San Francisco 311 open data…`); instant straight answer + checked city phone + county pointer for 73 Bay Area cities with no open data; plain message when a city's portal is down | Peer review on v6 ("little progress feedback in the embedded view"); outside user's Concord question; Dec 19 city portal outage |

## Real users

Real texters are counted with the event's own counter: each sender is sent as a keyed hash, never the phone number, and the event `/u.js` tag counts web visitors. The first outside texter was counted on Dec 18. The last five conversations (numbers and emails blanked) are always public at [/api/turns](https://civic-cataloger.vercel.app/api/turns).

### What real users told us

| Who | What they said | What we did |
|---|---|---|
| Outside user (not a builder or peer tester) | Wanted information about **Concord**. | Concord publishes no open data, so there is nothing to look up; 76 Bay Area cities are in the same position. Before, the AI said it couldn't look Concord up, without saying why or who to ask. v7: a question naming one of 73 of these cities (all but Alameda, Napa and Sonoma, which share a name with a county we cover) gets an instant reply, written by code, not the AI: "Concord doesn't publish its city data online, so I can't look that up. For this, try Concord City Hall: 925-671-3430. I can answer from Contra Costa County's public data: ask about it by name." Police questions get the police non-emergency line. Phone numbers for 8 of the largest of these cities were copied from their own websites; the rest get no number rather than a guessed one. |
| Peer reviewer @lu403369069lu | "The 'Looking up' state sat silent ... add progress steps; also surface the dataset's last-updated date." | v2: live progress steps, and the city's last-updated date beside every answer. |
| Peer reviewer @plucky-koala | Wanted "a one-line note on what a count includes (e.g. open vs. all reports)"; also saw a blank preview inside the event site. | v3: every answer now says what it counted ("574 open pothole reports ... status Open", "all records counted"). We tested the blank preview at every embedding setting and could not reproduce it; the page blocks no embedding. |
| Peer reviewer @arabella | "Too much text." | v4: simpler home page, shorter subtitle, clearer Ask button, simpler examples on phones. |
| Peer reviewer on v6 | "Answer took a few seconds with little progress feedback in the embedded view; a streaming/status line ('querying 311…') would reassure first-time users." | v7: flushed the first status line immediately before database init (`Querying San Francisco 311 open data…`), added a live spinner, animated bar, ticking timer and sticky status bar above the input box for compact embedded frames, and preserved underscores in field labels (`pavement_defect`). |

## How it works

- **One brain, two doors.** The text line (`/api/linq`) and the web box (`/api/brain`) call the same `replyTo()`, so every fix ships to both.
- **Code attaches the facts the AI must not invent:** source links, last-updated dates and contact phone numbers come from the data and a checked list, not from the model.
- **Where facts come from.** Every catalog record keeps three sections apart: `fromCity` (what the city published, plus the raw platform response), `measured` (computed from the data: row counts, empty columns, date range, staleness, duplicates) and `aiInferred` (written by an AI, with confidence and evidence). Exports to Markdown, DCAT-US and MARC21 (MARCXML).

### How the catalog grows each night

Each night at 2 am Pacific, an AI agent describes the next batch of datasets (up to 8) that have no guide yet, and saves them to the live catalog through the write tools of the MCP server.

1. **Pick.** A ranking chooses the datasets. Datasets flagged as stale, empty, broken, undocumented or likely duplicates are left out. Tables that answer live queries come first (Socrata, then CKAN, then ArcGIS map layers, then Junar). Cities with many clean datasets come before cities with few. Within a city, the datasets people view and download most come first, plus a bonus for anything updated in the last 90 days. No city gets more than 4 of the 8 places in a night.
2. **Study.** For each dataset the agent measures the data (row count, date range, empty columns, example values), reads the city's own description, and runs a few live queries: totals per year, the largest categories, and anything that looks wrong.
3. **Write.** The guide gives what one row means, the date range, headline numbers, a definition for each column, and the traps that would give a wrong answer (rows that repeat, data that stopped updating, codes that need translating). Every number in a guide comes from a query run that night, never from memory or from the city's own text. A claim that wasn't checked gets a lower confidence. The agent's notes and query results are kept for each run.
4. **Link.** Each new guide is linked to related datasets: a companion table in the same city (joined on a shared field such as a case number or street id), or the same kind of data in another city to compare.
5. **Record.** Datasets that can't be described (no rows, a dead link, timeouts) are recorded with the reason. A dataset that fails twice is never picked again.

Example: on Dec 19 it described Sonoma County defaulted property taxes and construction permits, Berkeley business licenses, Santa Clara County coroner deaths, and San Francisco campaign finance and street lists. It found that Sonoma's "past 48 months" permit data actually stops at May 30, 2025, and said so in the guide. It skipped two Sheriff's Office datasets that are empty because the county moved the data to its own website. The catalog now describes 35 of 10,722 datasets.

### Addresses

- `/` home page with the Text START button and web box; `/catalog` the catalog; `/benchmark` the live accuracy benchmark
- `/api/linq` Linq webhook; `/api/brain` web box; `/api/health`; `/api/turns`
- `/api/mcp` MCP server, read-only (search, read, query, export)
- `/api/mcp/<CATALOG_WRITE_SECRET>` MCP server with write tools (harvest, profile, write entries, link)
- `/api/status`, `/api/record?city=&id=` JSON behind the catalog page

## Develop

```
npm install
CATALOG_WRITE_SECRET=<16+ chars> npm run dev     # local database in .data/, no setup
npm test                                          # offline checks
E2E_BASE_URL=http://localhost:3000 E2E_WRITE_SECRET=<same> npx vitest run test/e2e.test.ts
```

Production uses Postgres from `DATABASE_URL` (or `POSTGRES_URL`, as Vercel's Neon integration sets it). Without one, Vercel deployments fall back to a temporary database that resets on cold starts. Cities are listed in `lib/portals.ts`.

Built from scratch during the sprint, starting Dec 13, 2026.
