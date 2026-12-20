# Changelog

Civic Cataloger, Merry Shipmas 2026 (Linq: One Text Away). Live at https://civic-cataloger.vercel.app, text line (415) 825-1345.

Each version lists what changed, the feedback behind it, and the code. Peer reviews came through the event's tester flow.

## v7, Dec 19: visible progress while it works, cities with no public data, and plain outage notices

Feedback behind this release:

1. **Peer review on v6:** *"Tapped 'Open potholes in SF': got 571 open reports (as of Dec 17) with exact 311 filters (Street Defect/pavementdefect/Open), source link and 6.2s timing—very trustworthy. The alert topic+city picker right after is a smart next step. Improvement: answer took a few seconds with little progress feedback in the embedded view; a streaming/status line ('querying 311…') would reassure first-time users."*
2. **Outside user (not a builder or tester):** asked about **Concord**. Concord publishes no open data, so there is nothing to look up. It is one of 73 Bay Area cities in the same position, which is why the catalog covers 34 places. Before this release the reply said it couldn't look Concord up, with no reason and no one to ask.
3. **City portal outage (Dec 19):** the company that runs many city data portals, including Oakland's and San Francisco's, went down during testing. Replies failed with a vague "couldn't look that up."

What we changed, by feedback item:

1. **Progress shows right away (review 1).** A status line such as *Querying San Francisco 311 open data…* now appears in about 0.6 seconds instead of 3.2. A spinner, a progress bar and a running timer sit just above the input box, so they stay in view even in the small embedded preview on the event site.
   **Field names shown correctly (review 1).** The reviewer's quote shows `pavementdefect`: the display was removing underscores. It now shows the city's real field name, `pavement_defect`.
2. **Straight answers for 73 cities with no public data (Concord question).** A question naming one of these cities gets an instant reply written by code, not the AI, on both the text line and the web box:
   > Concord doesn't publish its city data online, so I can't look that up.
   > For this, try Concord City Hall: 925-671-3430.
   > I can answer from Contra Costa County's public data: ask about it by name.

   Police and crime questions get the city's police non-emergency line where one is listed (Concord: 925-671-3333). Phone numbers for the 8 largest of these cities (Concord, Daly City, Walnut Creek, Cupertino, Novato, San Mateo, Pleasanton, San Rafael) were copied from each city's own website on Dec 19. The rest get no number rather than a guessed one. Alameda, Napa and Sonoma are excluded because each shares a name with a county we cover. Covered places such as "Santa Clara County", "East Palo Alto" and "South San Francisco" still get normal lookups.
3. **Plain outage replies (portal outage).** When a city's data site is down, the reply says so, names the site, and makes clear the problem is on the city's side, not Civic Cataloger's.

Code: `45ec035`, `e67a82a`, `62a4268`, with checks in `test/unlisted-cities.test.ts` and `test/label-fields.test.ts`.

## v6, Dec 18: built for checking claims at city hall

Why: our use case is a resident at a council meeting who hears a number and wants to check it from their phone. The page now says that in five seconds.

- Home page rebuilt around "Heard a number at city hall? Check it by text.", with the Text START button first and the privacy line under it ("Free · No app · No account · Phone numbers never stored").
- Calm, readable design for all ages; the phone preview opens with a real claim check (open pothole reports in San Francisco).
- New section on tracking potholes, street issues and local hazards; short "How it works" and "Three promises" sections.
- Catalog page redesigned: big search bar, a city and topic sidebar covering all 34 places, quality notes in plain words.
- Duplicate menu link removed.

Code: `e3fee53`, `b0231c4`, `13ccfff`, `d88bb56`.

## v5, Dec 18: honest about what it knows, and fast

Why: our own testing found answers that were slow (Palo Alto up to 25 s, 3 of 18 questions failed) and replies where the model could fill a gap from memory. Judges need every reply in under 15 seconds.

- Says upfront that answers come only from Bay Area cities' public data, under the question box, on the benchmark page and in the START greeting.
- Never makes up a number: every figure must come from a lookup of the city's data. When the data can't answer, it says so in one sentence.
- When it can't answer, it names who can, such as "For this, try Palo Alto City Clerk: (650) 329-2571." The contact is picked by code from a checked list copied from the cities' own websites (Palo Alto, San Francisco, San Jose, plus 511 for traffic); the AI never writes a phone number.
- Every answer within 15 seconds. Measured on 18 real questions: before, the slowest took 25 s and 3 failed; after, all 18 right and none over 12 s. Averages and totals are worked out by code, stalled city lookups are resent, and one quick retry covers the model service being overloaded.
- From Shelled AI: the benchmark scorer reads "down 5.1%" as -5.1, and the Copy button says "Copied" only when the copy worked.

Code: `34909a1`, `da1dd30`, `c00df7a`, `da42e1e`, `4b77613`.

## v4, Dec 18: alerts by text, and a simpler page

Feedback, from peer reviewer @arabella on v2: "too much text."

- Text SUBSCRIBE to get daily 311 updates (potholes, dumping, graffiti, streetlights and more) or Bay Area earthquake and weather warnings for a city, picked from a numbered menu. ALERTS OFF stops them (carriers block UNSUBSCRIBE).
- Home page rebuilt around texting: a phone preview that rolls through real conversations, and one tap from a preview to a text.
- From the review: home page simplified, bottom alerts box removed, shorter subtitle, clearer Ask button, simpler examples on phones.

Code: `13db3e0`, `0a13271`, `4c88381`, `41e9b51`, `7e66add`, `0619e4e`.

## v3, Dec 17: every number says what it counted

Feedback, from peer reviewer @plucky-koala on v2: wants "a one-line note on what a count includes (e.g. open vs. all reports)", and the embedded preview inside the event site stayed blank.

What we changed:

- Every answer says what was counted: the filters it used (for example "status Open") or "all records counted", so a number can be sanity-checked. San Francisco files potholes under "Street Defect" with subtype "pavement_defect", not "pothole"; the answer now names that exactly, and an empty lookup reports the real values of the field instead of a silent zero.
- Blank preview: we loaded the page at every embedding setting and it rendered each time; the site sends no headers that block embedding. We could not reproduce it.
- Slow lookups no longer sink an answer.
- Headline changed to "Citywide open data, one text away."
- Real outside users counted for the event: the event visitor counter on every page, and each texter counted by a keyed hash, never the phone number.

Note: the v3 release note on the event site credits @lu403369069lu, whose v2 review is covered above. The event form can't be edited after shipping, so the @plucky-koala credit for v3 is recorded here.

Code: `e465bad`, `4c4abb6`, `270939d`, `01994d8`, `b4bfc9a`.

## v2, Dec 17: the text line, and no more silent wait

Feedback, from peer reviewer @lu403369069lu on v1:

> I asked 'How many street trees does San Francisco have?' and got 144,734 in about 3.5 seconds, with the source named and the query explained. One improvement: the 'Looking up open data...' state sat silent for a while, so add progress steps; also surface the dataset's last-updated date next to the answer.

What we changed:

- Live progress steps while it works ("Searching San Francisco open data for 'street trees'...", "Querying San Francisco records...", "Checking numbers & writing cited answer...").
- The city's last-updated date beside every answer, from the city's portal, not the model: `Source: San Francisco Street Tree Inventory · Updated Dec 14, 2026 · 3.5 s`.
- **The text line went live:** text (415) 825-1345 and get the same cited answer by iMessage. START greets with examples, follow-ups remember the city, a typing indicator shows while it looks up, STOP stops replies. Every incoming text is checked to really come from Linq, and a text delivered twice is answered once. Phone numbers are never stored.
- After team testing: the START greeting goes out at once instead of waiting behind the typing indicator; people texting from an iMessage email address each get their own conversation.

Code: `e5d805f`, `f940d7a`, `e4aeb0c`, `118dfa9`.

## v1, Dec 17: ask a city, get the number

- Ask about any of 34 Bay Area cities, counties and the region on the web page and get the real number with the city's source link.
- 10,722 datasets from four different city portal systems (Socrata, ArcGIS, CKAN, Junar) under one search and live query.
- Answers written by an open model on Nebius (DeepSeek V4.1 Flash), chosen by grading models side by side on a 13-question benchmark.
- The same catalog works as an MCP server inside Claude.

Code: `4751c6c` and earlier (project started Dec 13).
