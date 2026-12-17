/**
 * Grades Nebius models on the public benchmark questions through the real brain, for picking
 * the model. Needs the network and a funded key, so it runs only when asked:
 *   BRAIN_MODELS="model-a,model-b" NEBIUS_API_KEY=... npx vitest run test/brain-benchmark.test.ts
 * Writes a table to BRAIN_BENCHMARK_OUT (default /tmp/brain-benchmark.json).
 */
import { writeFileSync } from "node:fs";
import { test } from "vitest";
import { answer, nebiusClient } from "@/lib/brain";
import { QUESTIONS, scoreAnswer, truthFor } from "@/lib/benchmark";

const models = (process.env.BRAIN_MODELS ?? "").split(",").map((m) => m.trim()).filter(Boolean);
const CANNOT = /\b(can(no|')t|does(n't| not)|no (data|dataset)|not (in|available|published)|unable)\b/i;

test.runIf(models.length > 0)("grade models on the benchmark", { timeout: 1800000 }, async () => {
  process.env.PGLITE_DIR = process.env.PGLITE_DIR ?? "memory";
  const truths = Object.fromEntries(await Promise.all(QUESTIONS.map(async (q) => [q.id, await truthFor(q.id)] as const)));
  // Models run side by side, questions one after another within each model.
  const table = await Promise.all(
    models.map(async (model) => {
      const rows = [];
      for (const q of QUESTIONS) {
        let reply = "";
        let ms = 0;
        let error: string | null = null;
        try {
          const r = await answer(q.text, [], null, nebiusClient(model));
          reply = r.reply;
          ms = r.latencyMs;
        } catch (e) {
          error = (e as Error).message;
        }
        const s = scoreAnswer(q, truths[q.id], reply, CANNOT.test(reply));
        rows.push({ id: q.id, accuracy: s.accuracy, ms, reply, expected: truths[q.id].value, error });
        console.log(`${model} ${q.id} ${s.accuracy} ${ms}ms ${error ?? reply.replace(/\n/g, " ").slice(0, 120)}`);
      }
      const mean = rows.reduce((a, r) => a + r.accuracy, 0) / rows.length;
      const times = rows.map((r) => r.ms).sort((a, b) => a - b);
      return { model, meanAccuracy: Math.round(mean * 10) / 10, medianMs: times[Math.floor(times.length / 2)], maxMs: times[times.length - 1], over15s: times.filter((t) => t > 15000).length, rows };
    }),
  );
  writeFileSync(process.env.BRAIN_BENCHMARK_OUT ?? "/tmp/brain-benchmark.json", JSON.stringify(table, null, 1));
  console.table(table.map(({ rows: _r, ...t }) => t));
});
