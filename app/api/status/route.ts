import { listCatalog, status } from "@/lib/catalog";
import { storageKind } from "@/lib/db";
import { PORTALS } from "@/lib/portals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only JSON for the live catalog page: progress per city and every dataset's state. */
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  if (city) {
    return Response.json({ status: await status(city), items: await listCatalog(city) });
  }
  const cities = [];
  for (const p of PORTALS) cities.push({ portal: p, status: await status(p.city) });
  return Response.json({ storage: storageKind(), cities });
}
