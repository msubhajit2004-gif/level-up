import { describe, expect, it } from "vitest";
import { MAX_DAILY_STEPS, addDays, buildSyncBatch, localDayBounds, startOfLocalDay, syncDays } from "./index";

const iso = (d: Date) => d.toISOString();
const hours = (b: { start: Date; end: Date }) => (b.end.getTime() - b.start.getTime()) / 3_600_000;

describe("local day boundaries follow the user's timezone, not the device's", () => {
  it("UTC", () => {
    const b = localDayBounds("2026-03-01", "UTC");
    expect([iso(b.start), iso(b.end)]).toEqual(["2026-03-01T00:00:00.000Z", "2026-03-02T00:00:00.000Z"]);
  });
  it("zones east and west of Greenwich, including half-hour offsets", () => {
    expect(iso(startOfLocalDay("2026-03-01", "Asia/Kolkata"))).toBe("2026-02-28T18:30:00.000Z");
    expect(iso(startOfLocalDay("2026-03-01", "Pacific/Kiritimati"))).toBe("2026-02-28T10:00:00.000Z");
    expect(iso(startOfLocalDay("2026-03-01", "Pacific/Pago_Pago"))).toBe("2026-03-01T11:00:00.000Z");
    expect(iso(startOfLocalDay("2026-01-15", "America/New_York"))).toBe("2026-01-15T05:00:00.000Z");
  });
  it("DST: the spring-forward day is 23 hours and the fall-back day is 25", () => {
    const spring = localDayBounds("2026-03-08", "America/New_York");
    expect([iso(spring.start), iso(spring.end), hours(spring)]).toEqual(["2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z", 23]);
    const fall = localDayBounds("2026-11-01", "America/New_York");
    expect([iso(fall.start), iso(fall.end), hours(fall)]).toEqual(["2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z", 25]);
    const eu = localDayBounds("2026-03-29", "Europe/London");
    expect(hours(eu)).toBe(23);
  });
  it("consecutive days are contiguous with no gap or overlap, even across DST", () => {
    for (const tz of ["America/New_York", "Europe/London", "Asia/Kolkata", "Australia/Sydney", "Pacific/Kiritimati"]) {
      let day = "2026-03-01";
      for (let i = 0; i < 40; i++) {
        const next = addDays(day, 1);
        expect(iso(localDayBounds(day, tz).end), `${tz} ${day}`).toBe(iso(localDayBounds(next, tz).start));
        day = next;
      }
    }
  });
});

describe("sync batch", () => {
  it("covers the last 30 local days, oldest first", () => {
    const d = syncDays("2026-03-30");
    expect(d).toHaveLength(30);
    expect(d[0]).toBe("2026-03-01");
    expect(d[29]).toBe("2026-03-30");
  });

  it("leaves out days with no data source or no steps, so manual entry for them keeps working", () => {
    const b = buildSyncBatch([
      { day: "2026-03-03", steps: 0, hasData: false }, // Health Connect reports 0 for 'nothing recorded'
      { day: "2026-03-02", steps: 4200.4, hasData: true },
      { day: "2026-03-04", steps: 0, hasData: true },
      { day: "2026-03-01", steps: 9000, hasData: true },
      { day: "2026-03-05", steps: 1234, hasData: false },
    ]);
    expect(b).toEqual({ days: ["2026-03-01", "2026-03-02"], steps: [9000, 4200] });
  });

  it("drops impossible values and duplicate days (last one wins), never exceeding the server's limits", () => {
    const b = buildSyncBatch([
      { day: "2026-03-01", steps: MAX_DAILY_STEPS + 1, hasData: true },
      { day: "2026-03-02", steps: Number.NaN, hasData: true },
      { day: "2026-03-03", steps: -5, hasData: true },
      { day: "2026-03-04", steps: 100, hasData: true },
      { day: "2026-03-04", steps: 250, hasData: true },
    ]);
    expect(b).toEqual({ days: ["2026-03-04"], steps: [250] });
    expect(buildSyncBatch([])).toEqual({ days: [], steps: [] });
  });
});
