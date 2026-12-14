import { timingSafeEqual } from "node:crypto";
import { writeHandler } from "@/lib/mcp";

export const runtime = "nodejs";
export const maxDuration = 60;

function allowed(secret: string): boolean {
  const expected = process.env.CATALOG_WRITE_SECRET;
  if (!expected || expected.length < 16) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(request: Request, context: { params: Promise<{ secret: string }> }) {
  const { secret } = await context.params;
  if (!allowed(secret)) return new Response("Not found", { status: 404 });
  return writeHandler(request);
}

export { handle as GET, handle as POST, handle as DELETE };
