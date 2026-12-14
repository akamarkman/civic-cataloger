import { PGlite } from "@electric-sql/pglite";
import { expect, test } from "vitest";
import { SCHEMA } from "@/lib/db";

test("schema splits into whole statements, as the hosted database runs it", () => {
  // The hosted path runs SCHEMA one statement at a time, split on semicolons.
  for (const statement of SCHEMA.split(";").map((s) => s.trim()).filter(Boolean)) {
    const code = statement.split("\n").filter((l) => !l.trim().startsWith("--")).join(" ").trim();
    expect(code).toMatch(/^(create|update|delete|insert)\b/i);
  }
});

test("old ArcGIS records under palo-alto move to palo-alto-gis once; Junar records stay", async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  await pg.exec(`insert into datasets (city, source_id, platform, title, meta) values ('palo-alto','x','arcgis','t','{}'), ('palo-alto','dataviews-1','junar','j','{}');
    insert into entries (city, source_id, fields) values ('palo-alto','x','{}'), ('palo-alto','dataviews-1','{}');
    insert into links (city_a, id_a, city_b, id_b, join_key) values ('palo-alto','x','palo-alto','x','k');
    insert into harvest_state (city) values ('palo-alto');`);
  await pg.exec(SCHEMA); // a cold start
  const rows = async (sql: string) => (await pg.query<Record<string, unknown>>(sql)).rows;
  expect(await rows(`select city, source_id from datasets order by source_id`)).toEqual([
    { city: "palo-alto", source_id: "dataviews-1" },
    { city: "palo-alto-gis", source_id: "x" },
  ]);
  expect(await rows(`select city from entries where source_id = 'x'`)).toEqual([{ city: "palo-alto-gis" }]);
  expect(await rows(`select city_a, city_b from links`)).toEqual([{ city_a: "palo-alto-gis", city_b: "palo-alto-gis" }]);
  expect(await rows(`select * from harvest_state`)).toEqual([]);
  // Junar harvest progress written afterwards survives later cold starts.
  await pg.exec(`insert into harvest_state (city, next_offset) values ('palo-alto', 3)`);
  await pg.exec(SCHEMA);
  expect(await rows(`select next_offset from harvest_state where city = 'palo-alto'`)).toEqual([{ next_offset: 3 }]);
});
