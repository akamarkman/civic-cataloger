import { getRecord, rawRecord } from "@/lib/catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One dataset's full catalog record plus the platform's raw response, read-only. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const city = params.get("city");
  const id = params.get("id");
  if (!city || !id) return Response.json({ error: "city and id are required" }, { status: 400 });
  const record = await getRecord(city, id);
  if (!record) return Response.json({ error: "not in the catalog" }, { status: 404 });
  return Response.json({ ...record, raw: await rawRecord(city, id) });
}
