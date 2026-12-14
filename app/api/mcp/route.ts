import { readOnlyHandler } from "@/lib/mcp";

export const runtime = "nodejs";
export const maxDuration = 60;

export { readOnlyHandler as GET, readOnlyHandler as POST, readOnlyHandler as DELETE };
