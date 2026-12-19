import { describe, expect, test } from "vitest";
import { labelFields } from "@/lib/tools";

describe("labelFields", () => {
  test("finds fields compared with quoted words, skipping date ranges", () => {
    expect(
      labelFields("lower(service_subtype) like '%pothole%' AND requested_datetime between '2025-01-01' and '2025-12-31'"),
    ).toEqual(["service_subtype"]);
    expect(labelFields("status_description = 'Open' AND service_name in ('Street Defect', 'Street Defects')")).toEqual([
      "status_description",
      "service_name",
    ]);
    expect(labelFields("requested_datetime > '2025-01-01'")).toEqual([]);
    expect(labelFields(undefined)).toEqual([]);
  });
});

describe("withTimeout", () => {
  test("passes a fast result through and rejects a slow one with the message", async () => {
    const { withTimeout } = await import("@/lib/http");
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7);
    await expect(withTimeout(new Promise(() => {}), 20, "too slow")).rejects.toThrow("too slow");
  });
});

describe("cleanReply", () => {
  test("strips markdown but keeps underscores inside field labels like pavement_defect", async () => {
    const { cleanReply } = await import("@/lib/brain");
    expect(cleanReply("571 open reports (**Street Defect** / `pavement_defect` / _Open_)")).toBe(
      "571 open reports (Street Defect / pavement_defect / Open)",
    );
  });
});
