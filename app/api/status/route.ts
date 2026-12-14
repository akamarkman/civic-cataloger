import { countsByPlace, listPlace, placeStatus } from "@/lib/catalog";
import { storageKind } from "@/lib/db";
import { PLACES } from "@/lib/portals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Read-only JSON for the live catalog page: progress per city and every dataset's state. */
export async function GET(request: Request) {
  const city = new URL(request.url).searchParams.get("city");
  try {
    if (city) return Response.json({ status: await placeStatus(city), items: await listPlace(city) });
    const counts = await countsByPlace();
    const cities = PLACES.map((p) => ({
      key: p.key,
      name: p.name,
      kind: p.kind,
      sources: p.sources.map((s) => ({ source: s.city, label: s.sourceLabel, platform: s.platform, homepage: s.homepage })),
      counts: counts[p.key],
    }));
    return Response.json({ storage: storageKind(), cities });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 400 });
  }
}
