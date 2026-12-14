import { createMcpHandler } from "mcp-handler";
import { SERVER_INSTRUCTIONS, registerTools } from "./tools";

const SERVER_INFO = { name: "civic-cataloger", version: "0.1.0" };

/** Anyone can read the catalog through this one. */
export const readOnlyHandler = createMcpHandler((server) => registerTools(server, { canWrite: false }), {
  serverInfo: SERVER_INFO,
  instructions: `${SERVER_INSTRUCTIONS}\n\nThis connection is read-only: the catalog can be searched and read but not changed.`,
});

/** Behind the secret address: can also harvest, profile, and write the catalog. */
export const writeHandler = createMcpHandler((server) => registerTools(server, { canWrite: true }), {
  serverInfo: SERVER_INFO,
  instructions: SERVER_INSTRUCTIONS,
});
