import { expect, test } from "vitest";

process.env.PGLITE_DIR = "memory";
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

test.skipIf(!process.env.BENCH_LIVE)("a run is scored on the server against the live key and lands on the leaderboard", async () => {
  const bench = await import("@/lib/benchmark");
  const saved = await bench.saveRun({
    assistant: "Test assistant",
    setup: "With Civic Cataloger",
    answers: [
      { questionId: "pa-pavement-oldest", answer: "1907", cannotAnswer: false },
      { questionId: "pa-scooters", answer: "", cannotAnswer: true },
      { questionId: "pa-road-problems", answer: "about 120 reports", cannotAnswer: false },
    ],
  });
  expect(saved.scores.map((s) => s.band)).toEqual(["green", "green", "red"]);
  expect(saved.answered).toBe(3);
  expect(saved.mean).toBeCloseTo(200 / bench.QUESTIONS.length, 1);
  const board = await bench.leaderboard();
  expect(board[0]).toMatchObject({ assistant: "Test assistant", answered: 3, bands: { green: 2, red: 1 } });
  const again = await bench.truthFor("pa-pavement-oldest");
  expect(again.value).toBe(1907);
}, 120000);
