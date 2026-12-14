import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  // Each catalog test file runs its own in-memory Postgres; one at a time keeps memory low.
  test: { testTimeout: 60000, fileParallelism: false },
});
