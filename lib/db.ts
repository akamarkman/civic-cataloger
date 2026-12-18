/**
 * The catalog database. Hosted Postgres (Neon) when DATABASE_URL is set, which is how it
 * runs on Vercel; otherwise an in-process Postgres (PGlite) stored under .data/, so the
 * server runs locally with no setup. Both speak the same SQL.
 */

type Row = Record<string, unknown>;
export type Query = (text: string, params?: unknown[]) => Promise<Row[]>;

export const SCHEMA = `
create table if not exists datasets (
  city text not null,
  source_id text not null,
  platform text not null,
  title text not null,
  meta jsonb not null,
  raw jsonb,
  harvested_at timestamptz not null default now(),
  primary key (city, source_id)
);
create table if not exists profiles (
  city text not null,
  source_id text not null,
  profile jsonb not null,
  flags jsonb not null,
  profiled_at timestamptz not null default now(),
  primary key (city, source_id)
);
create table if not exists entries (
  city text not null,
  source_id text not null,
  fields jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (city, source_id)
);
create table if not exists entry_history (
  id serial primary key,
  city text not null,
  source_id text not null,
  fields jsonb not null,
  written_at timestamptz not null default now()
);
create table if not exists links (
  id serial primary key,
  city_a text not null,
  id_a text not null,
  city_b text not null,
  id_b text not null,
  join_key text not null,
  note text,
  provenance text not null default 'ai_inferred',
  created_at timestamptz not null default now(),
  unique (city_a, id_a, city_b, id_b, join_key)
);
create table if not exists harvest_state (
  city text primary key,
  next_offset integer,
  total integer,
  harvested integer not null default 0,
  done boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists benchmark_truth (
  question_id text primary key,
  truth jsonb not null,
  computed_at timestamptz not null default now()
);
create table if not exists benchmark_runs (
  id serial primary key,
  assistant text not null,
  setup text not null,
  answers jsonb not null,
  scores jsonb not null,
  mean_accuracy real not null,
  answered integer not null,
  created_at timestamptz not null default now()
);
create table if not exists conversations (
  id text primary key,
  channel text not null,
  city text,
  updated_at timestamptz not null default now()
);
create table if not exists turns (
  id serial primary key,
  conversation text not null,
  channel text not null,
  role text not null,
  text text not null,
  model text,
  latency_ms integer,
  tokens_per_sec real,
  created_at timestamptz not null default now()
);
create index if not exists turns_conversation on turns (conversation, id);
create table if not exists webhook_events (
  event_id text primary key,
  received_at timestamptz not null default now()
);
create table if not exists subscriptions (
  id serial primary key,
  subscriber text not null,
  channel text not null,
  city text not null,
  topic text not null,
  cadence text not null,
  active boolean not null default true,
  chat_id text,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (subscriber, city, topic)
);
alter table subscriptions add column if not exists chat_id text;
alter table subscriptions add column if not exists last_sent_at timestamptz;
create table if not exists subscription_flows (
  subscriber text primary key,
  step text not null,
  topic text,
  city text,
  updated_at timestamptz not null default now()
);
-- One-time move (2026-12-13): "palo-alto" was the ArcGIS map data before the city's Junar
-- portal took that name. Moves earlier ArcGIS records to "palo-alto-gis", a no-op afterwards.
delete from harvest_state where city = 'palo-alto' and exists (select 1 from datasets where city = 'palo-alto' and platform = 'arcgis');
update entries set city = 'palo-alto-gis' where city = 'palo-alto' and source_id in (select source_id from datasets where city = 'palo-alto' and platform = 'arcgis');
update profiles set city = 'palo-alto-gis' where city = 'palo-alto' and source_id in (select source_id from datasets where city = 'palo-alto' and platform = 'arcgis');
update entry_history set city = 'palo-alto-gis' where city = 'palo-alto' and source_id in (select source_id from datasets where city = 'palo-alto' and platform = 'arcgis');
update links set city_a = 'palo-alto-gis' where city_a = 'palo-alto' and id_a in (select source_id from datasets where city = 'palo-alto' and platform = 'arcgis');
update links set city_b = 'palo-alto-gis' where city_b = 'palo-alto' and id_b in (select source_id from datasets where city = 'palo-alto' and platform = 'arcgis');
update datasets set city = 'palo-alto-gis' where city = 'palo-alto' and platform = 'arcgis';
`;

declare global {
  // eslint-disable-next-line no-var
  var __civicCatalogDb: Promise<Query> | undefined;
}

async function connect(): Promise<Query> {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  let query: Query;
  if (url) {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(url);
    query = async (text, params = []) => (await sql.query(text, params)) as Row[];
    for (const statement of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
      await query(statement);
    }
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    // On Vercel without a hosted database only /tmp is writable, and it is wiped between
    // cold starts: the server still works, but the catalog does not persist.
    const dir = process.env.PGLITE_DIR ?? (process.env.VERCEL ? "/tmp/pglite" : ".data/pglite");
    if (dir !== "memory") {
      const { mkdirSync } = await import("node:fs");
      const { dirname } = await import("node:path");
      mkdirSync(dirname(dir), { recursive: true });
    }
    const db = dir === "memory" ? new PGlite() : new PGlite(dir);
    await db.exec(SCHEMA);
    query = async (text, params = []) => (await db.query<Row>(text, params)).rows;
  }
  return query;
}

/** "hosted" when the catalog persists in Postgres, "temporary" when it lives in a wiped /tmp. */
export function storageKind(): "hosted" | "local" | "temporary" {
  if (process.env.DATABASE_URL || process.env.POSTGRES_URL) return "hosted";
  return process.env.VERCEL ? "temporary" : "local";
}

export function db(): Promise<Query> {
  if (!globalThis.__civicCatalogDb) {
    globalThis.__civicCatalogDb = connect().catch((error) => {
      globalThis.__civicCatalogDb = undefined;
      throw error;
    });
  }
  return globalThis.__civicCatalogDb;
}
