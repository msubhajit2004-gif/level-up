import { activityStreak, addDays, heatLevel, type DayActivity } from "@levelup/shared";
import { describe, expect, it, vi } from "vitest";

// activity.ts imports a React hook module; only the pure functions are exercised here.
vi.mock("@/lib/hooks", () => ({ useSupabase: () => ({}) }));

import { buildYearGrid, contribCount, contribLevel, emptyContribDay, summarize, type ContribDay } from "./activity";

const TODAY = "2026-11-04"; // a Wednesday
const day = (d: string, over: Partial<ContribDay> = {}): ContribDay => ({ ...emptyContribDay(d), ...over });
const map = (days: ContribDay[]) => new Map(days.map((d) => [d.day, d]));
const dow = (iso: string) => (new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7;

describe("buildYearGrid", () => {
  it("the current year is exactly 52 week columns of 7 days, Monday first, ending this week", () => {
    const g = buildYearGrid(2026, TODAY);
    expect(g.weeks).toHaveLength(52);
    expect(g.rolling).toBe(true);
    for (const w of g.weeks) {
      expect(w).toHaveLength(7);
      expect(dow(w[0].day)).toBe(0);
      expect(dow(w[6].day)).toBe(6);
    }
    expect(g.to).toBe(TODAY);
    expect(g.weeks[51].some((c) => c.day === TODAY)).toBe(true);
  });

  it("days after today are padding, never data", () => {
    const g = buildYearGrid(2026, TODAY);
    const future = g.weeks.flat().filter((c) => c.day > TODAY);
    expect(future.length).toBe(4); // Thu to Sun of this week
    expect(future.every((c) => !c.inRange)).toBe(true);
  });

  it("cells are consecutive days with no gaps or repeats", () => {
    const flat = buildYearGrid(2026, TODAY).weeks.flat();
    flat.forEach((c, i) => i > 0 && expect(c.day).toBe(addDays(flat[i - 1].day, 1)));
  });

  it("a past year covers its whole calendar year, and only that year is in range", () => {
    const g = buildYearGrid(2025, TODAY);
    expect(g.rolling).toBe(false);
    expect([52, 53, 54]).toContain(g.weeks.length);
    const inRange = g.weeks.flat().filter((c) => c.inRange);
    expect(inRange).toHaveLength(365);
    expect(inRange[0].day).toBe("2025-01-01");
    expect(inRange[inRange.length - 1].day).toBe("2025-12-31");
  });

  it("a leap year has 366 days in range", () => {
    expect(buildYearGrid(2024, TODAY).weeks.flat().filter((c) => c.inRange)).toHaveLength(366);
  });

  it("month labels are in order and never closer than 3 columns", () => {
    const { months } = buildYearGrid(2026, TODAY);
    expect(months.length).toBeGreaterThanOrEqual(10);
    months.forEach((m, i) => i > 0 && expect(m.col - months[i - 1].col).toBeGreaterThanOrEqual(3));
  });
});

describe("levels", () => {
  it("counts the tracked areas that have something logged", () => {
    expect(contribCount(undefined)).toBe(0);
    expect(contribCount(day("d"))).toBe(0);
    expect(contribCount(day("d", { habits: 3, water_ml: 500, mood: 4 }))).toBe(3);
    expect(contribCount(day("d", { habits: 1, workouts: 1, focus_minutes: 25, meals_kcal: 500, water_ml: 250, sleep_min: 400, mood: 3 }))).toBe(7);
  });

  it("five levels, identical to the shared heatLevel used by the Progress page", () => {
    for (let n = 0; n <= 7; n++) {
      const flags = [n > 0, n > 1, n > 2, n > 3, n > 4, n > 5, n > 6];
      const d: DayActivity = {
        day: "x", habits_done: flags[0] ? 1 : 0, workouts: flags[1] ? 1 : 0, focus_minutes: flags[2] ? 1 : 0, meals_kcal: flags[3] ? 1 : 0,
        water_ml: flags[4] ? 1 : 0, sleep_min: flags[5] ? 1 : 0, mood_avg: flags[6] ? 3 : null, steps: null, xp: 0,
      };
      expect(contribLevel(n)).toBe(heatLevel(d));
    }
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(contribLevel)).size).toBe(5);
  });
});

describe("summarize", () => {
  const grid = () => buildYearGrid(2026, TODAY);

  it("totals, active days and streaks come only from recorded days", () => {
    const days = map([
      day("2026-11-04", { habits: 2, workouts: 1 }), // 2
      day("2026-11-03", { habits: 1 }), // 1
      day("2026-11-02", { water_ml: 500, sleep_min: 420, mood: 4 }), // 3
      day("2026-10-20", { habits: 1 }), // isolated
    ]);
    const s = summarize(grid(), days, TODAY);
    expect(s.total).toBe(2 + 1 + 3 + 1);
    expect(s.activeDays).toBe(4);
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
  });

  it("a quiet today does not break the streak yet, but a quiet yesterday does", () => {
    const aliveYesterday = map([day("2026-11-03", { habits: 1 }), day("2026-11-02", { habits: 1 })]);
    expect(summarize(grid(), aliveYesterday, TODAY).currentStreak).toBe(2);
    const brokenYesterday = map([day("2026-11-02", { habits: 1 })]);
    expect(summarize(grid(), brokenYesterday, TODAY).currentStreak).toBe(0);
  });

  it("matches the Progress page's activityStreak for the same data", () => {
    const logged = ["2026-11-04", "2026-11-03", "2026-11-02", "2026-11-01", "2026-10-30"];
    const mine = summarize(grid(), map(logged.map((d) => day(d, { workouts: 1 }))), TODAY).currentStreak;
    const theirs = activityStreak(
      logged.map((d) => ({ day: d, habits_done: 0, workouts: 1, focus_minutes: 0, meals_kcal: 0, water_ml: 0, sleep_min: 0, mood_avg: null, steps: null, xp: 0 })),
      TODAY,
    );
    expect(mine).toBe(theirs);
    expect(mine).toBe(4);
  });

  it("an empty year is all zeros", () => {
    expect(summarize(grid(), new Map(), TODAY)).toEqual({ total: 0, activeDays: 0, longestStreak: 0, currentStreak: 0 });
  });

  it("a past year measures its own streaks and ends on Dec 31", () => {
    const g = buildYearGrid(2025, TODAY);
    const days = map([day("2025-12-31", { habits: 1 }), day("2025-12-30", { habits: 1 }), day("2025-06-01", { habits: 1 }), day("2024-12-31", { habits: 5 })]);
    const s = summarize(g, days, TODAY);
    expect(s.total).toBe(3); // 2024 data is outside the year
    expect(s.currentStreak).toBe(2);
    expect(s.longestStreak).toBe(2);
  });
});
