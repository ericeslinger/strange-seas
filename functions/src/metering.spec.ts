import { describe, expect, it } from "vitest";

import { dayKey, estimatedCostUsd, monthKey } from "./metering";

describe("metering keys", () => {
  it("uses UTC calendar buckets", () => {
    const now = new Date("2026-08-17T23:59:59.000Z");
    expect(monthKey(now)).toBe("2026-08");
    expect(dayKey(now)).toBe("2026-08-17");
  });
});

describe("estimatedCostUsd", () => {
  it("scales per million characters", () => {
    expect(estimatedCostUsd(1_000_000, "gemini")).toBe(30);
    expect(estimatedCostUsd(500, "chirp")).toBeCloseTo(0.015);
  });

  it("prices an unknown provider conservatively rather than free", () => {
    expect(estimatedCostUsd(1_000_000, "someday")).toBe(30);
  });
});
