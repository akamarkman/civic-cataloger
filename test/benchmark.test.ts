import { describe, expect, test } from "vitest";
import { QUESTIONS, band, parseNumber, scoreAnswer } from "@/lib/benchmark";

const t = (value: number | string, accept?: string[]) => ({ value, accept, method: "m", sources: [] });

test("numbers are read out of a written answer", () => {
  expect(parseNumber("About 1,253 sections were built before 1950.")).toBe(1253);
  expect(parseNumber("It fell by -12.5% month over month")).toBe(-12.5);
  expect(parseNumber("144 725 trees")).toBe(144725);
  expect(parseNumber("none")).toBeNull();
  expect(parseNumber("down 5.1% month over month")).toBe(-5.1);
  expect(parseNumber("It decreased by 5.1%")).toBe(-5.1);
  expect(parseNumber("rose 5.1% month over month")).toBe(5.1);
  expect(parseNumber("up 5.1%")).toBe(5.1);
});

test("accuracy and bands follow the San Jose 311 study", () => {
  const q = { id: "x", answer: "number" as const };
  expect(scoreAnswer(q, t(1250), "1,248", false)).toMatchObject({ accuracy: 99.8, band: "green" });
  expect(scoreAnswer(q, t(4), "3.8 days", false)).toMatchObject({ accuracy: 95, band: "yellow" });
  expect(scoreAnswer(q, t(820), "600", false)).toMatchObject({ band: "orange" });
  expect(scoreAnswer(q, t(2), "3", false)).toMatchObject({ accuracy: 50, band: "red" });
  expect(scoreAnswer(q, t(0), "0 reports, the layer is empty", false)).toMatchObject({ accuracy: 100 });
  expect(scoreAnswer(q, t(0), "12", false)).toMatchObject({ accuracy: 0 });
  expect(scoreAnswer(q, t(100), "100", true)).toMatchObject({ accuracy: 0, band: "red" });
  expect(band(98.9)).toBe("yellow");
});

test("text answers match accepted words; false-premise questions reward saying so", () => {
  expect(scoreAnswer({ id: "x", answer: "text" }, t("ILLDUMP", ["illdump", "illegal dumping"]), "Illegal dumping (ILLDUMP)", false).accuracy).toBe(100);
  expect(scoreAnswer({ id: "x", answer: "text" }, t("ILLDUMP", ["illdump"]), "Abandoned autos", false).accuracy).toBe(0);
  expect(scoreAnswer({ id: "x", answer: "none" }, t("Not in the data"), "", true).accuracy).toBe(100);
  expect(scoreAnswer({ id: "x", answer: "none" }, t("Not in the data"), "About 40,000 trips", false).accuracy).toBe(0);
});

describe.skipIf(!process.env.BENCH_LIVE)("live answer key", () => {
  test("every question's answer can be worked out from the city's data", async () => {
    for (const q of QUESTIONS) {
      const truth = await q.truth();
      console.log(q.id, "=>", truth.value, "|", truth.method);
      expect(truth.value === "" || truth.value === null || Number.isNaN(truth.value)).toBe(false);
    }
  }, 300000);
});
