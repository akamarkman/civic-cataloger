# Civic Cataloger

An MCP server that gives any AI assistant one set of tools across city open-data portals
(Socrata, CKAN, ArcGIS), and a permanent catalog the AI writes as it works: summaries,
column definitions, subject headings, coverage, data-quality flags, and links between
datasets. Exports to Markdown, DCAT-US, and MARC21 (MARCXML).

Cities: Palo Alto (ArcGIS), San Francisco (Socrata), San Jose (CKAN). Add one in `lib/portals.ts`.

## Addresses

- `/` live catalog page
- `/api/mcp` MCP server, read-only (search, read, query, export)
- `/api/mcp/<CATALOG_WRITE_SECRET>` MCP server with write tools (harvest, profile, write entries, link)
- `/api/status`, `/api/record?city=&id=` JSON behind the page

Connect in Claude: Settings > Connectors > Add custom connector > paste the address.

## Where facts come from

Every record keeps three sections apart: `fromCity` (what the city published, plus the raw
platform response), `measured` (computed from the data: row counts, empty columns, date
range, staleness, duplicates), and `aiInferred` (written by an AI, with confidence and evidence).

## Develop

```
npm install
CATALOG_WRITE_SECRET=<16+ chars> npm run dev     # local database in .data/, no setup
npm test                                          # offline checks
E2E_BASE_URL=http://localhost:3000 E2E_WRITE_SECRET=<same> npx vitest run test/e2e.test.ts
```

Production uses Postgres from `DATABASE_URL` (or `POSTGRES_URL`, as Vercel's Neon integration sets it).
Without one, Vercel deployments fall back to a temporary database that resets on cold starts.
