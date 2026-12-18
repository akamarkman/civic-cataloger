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
