import { describe, expect, it } from "vitest";
import { dashboardRanges, formatFen, healthState } from "./utils";

describe("money and date helpers", () => {
  it("formats integer fen without floating point drift", () => {
    expect(formatFen(2850)).toContain("28.50");
  });

  it("builds Shanghai day and month ranges", () => {
    const ranges = dashboardRanges(new Date("2026-07-29T06:30:00.000Z"));
    expect(ranges.today.from).toBe("2026-07-28T16:00:00.000Z");
    expect(ranges.month.from).toBe("2026-06-30T16:00:00.000Z");
    expect(ranges.month.to).toBe("2026-07-31T16:00:00.000Z");
  });
});

describe("device health", () => {
  it("prioritizes revoked and paused states", () => {
    expect(
      healthState({
        revokedAt: "2026-07-29T00:00:00Z",
        syncPaused: false,
        listenerEnabled: true,
        lastSeenAt: new Date().toISOString(),
      }).label,
    ).toBe("已撤销");
    expect(
      healthState({
        revokedAt: null,
        syncPaused: true,
        listenerEnabled: true,
        lastSeenAt: new Date().toISOString(),
      }).label,
    ).toBe("已暂停");
  });
});
