import { db, storageKind } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let database = "ok";
  try {
    await (await db())("select 1");
  } catch (e) {
    database = `error: ${(e as Error).message}`;
  }
  const body = {
    ok: database === "ok" && Boolean(process.env.NEBIUS_API_KEY && process.env.NEBIUS_MODEL_ID),
    database,
    storage: storageKind(),
    model: process.env.NEBIUS_MODEL_ID ?? null,
    modelConfigured: Boolean(process.env.NEBIUS_API_KEY && process.env.NEBIUS_MODEL_ID),
    textLine: Boolean(process.env.LINQ_API_KEY && process.env.LINQ_WEBHOOK_SECRET),
    checkedInMs: Date.now() - started,
    time: new Date().toISOString(),
  };
  return Response.json(body, { status: body.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
