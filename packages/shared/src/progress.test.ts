import { describe, expect, it } from "vitest";
import {
  EXPORT_TABLES,
  activeAreas,
  activityStreak,
  averageOf,
  heatLevel,
  heatmapWeeks,
  isActiveDay,
  percentChange,
  weekOverWeek,
  type DayActivity,
} from "./index";

const day = (iso: string, over: Partial<DayActivity> = {}): DayActivity => ({
  day: iso, habits_done: 0, workouts: 0, focus_minutes: 0, meals_kcal: 0, water_ml: 0, sleep_min: 0, mood_avg: null, steps: null, xp: 0, ...over,
});
const series = (start: string, n: number, over: (i: number) => Partial<DayActivity> = () => ({})) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.parse(start + "T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
    return day(d, over(i));
  });

describe("activity", () => {
  it("counts the areas with something logged; steps and XP alone do not make a day active", () => {
    expect(activeAreas(day("2026-03-01"))).toBe(0);
    expect(activeAreas(day("2026-03-01", { habits_done: 2, water_ml: 500, mood_avg: 3 }))).toBe(3);
    expect(isActiveDay(day("2026-03-01", { steps: 9000, xp: 50 }))).toBe(false);
    expect(isActiveDay(day("2026-03-01", { sleep_min: 400 }))).toBe(true);
  });
  it("heat levels grow with the number of active areas", () => {
    const lv = (n: number) => heatLevel(day("2026-03-01", { habits_done: n > 0 ? 1 : 0, workouts: n > 1 ? 1 : 0, focus_minutes: n > 2 ? 5 : 0, meals_kcal: n > 3 ? 1 : 0, water_ml: n > 4 ? 1 : 0 }));
    expect([0, 1, 2, 3, 4, 5].map(lv)).toEqual([0, 1, 2, 3, 3, 4]);
  });
});

describe("activity streak", () => {
  it("counts consecutive active days ending today", () => {
    const d = series("2026-03-01", 10, (i) => (i >= 5 ? { habits_done: 1 } : {})); // 6th to 10th day active
    expect(activityStreak(d, "2026-03-10")).toBe(5);
  });
  it("stays alive when today is empty but yesterday was active", () => {
    const d = series("2026-03-01", 10, (i) => (i >= 5 && i < 9 ? { water_ml: 250 } : {}));
    expect(activityStreak(d, "2026-03-10")).toBe(4);
  });
  it("breaks after a gap, and is zero with no activity", () => {
    const d = series("2026-03-01", 10, (i) => (i === 3 || i === 9 ? { workouts: 1 } : {}));
    expect(activityStreak(d, "2026-03-10")).toBe(1);
    expect(activityStreak(series("2026-03-01", 10), "2026-03-10")).toBe(0);
  });
});

describe("week over week", () => {
  it("sums the last 7 days against the 7 before", () => {
    const d = series("2026-03-01", 14, (i) => (i < 7 ? { xp: 10, workouts: 1 } : { xp: 30, workouts: 2, focus_minutes: 25 }));
    const w = weekOverWeek(d);
    expect(w.hasPrevious).toBe(true);
    expect(w.previous).toMatchObject({ xp: 70, workouts: 7, focus_minutes: 0, active_days: 7 });
    expect(w.current).toMatchObject({ xp: 210, workouts: 14, focus_minutes: 175, active_days: 7 });
    expect(percentChange(w.current.xp, w.previous.xp)).toBe(200);
  });
  it("has no baseline with fewer than 14 days, and percent change is null without one", () => {
    expect(weekOverWeek(series("2026-03-01", 9)).hasPrevious).toBe(false);
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(50, 100)).toBe(-50);
  });
  it("averages only the days that have a value", () => {
    expect(averageOf([null, 400, 0, 500])).toBe(450);
    expect(averageOf([null, null])).toBeNull();
  });
});

describe("heatmap layout", () => {
  it("columns are Monday to Sunday weeks, with the first week padded to its start", () => {
    // 2026-03-04 is a Wednesday: two empty cells (Mon, Tue) lead the first column.
    const weeks = heatmapWeeks(series("2026-03-04", 12));
    expect(weeks[0].slice(0, 2)).toEqual([null, null]);
    expect(weeks[0][2]?.day).toBe("2026-03-04");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(12);
    expect(heatmapWeeks([])).toEqual([]);
  });
});

describe("data export", () => {
  it("covers every table that holds user data, once each, and pages by a stable column", () => {
    const names = EXPORT_TABLES.map((t) => t.table);
    expect(new Set(names).size).toBe(names.length);
    for (const must of ["profiles", "journal_entries", "meal_logs", "body_photos", "xp_events", "daily_steps", "user_achievements", "care_logs"]) {
      expect(names).toContain(must);
    }
    expect(EXPORT_TABLES.find((t) => t.table === "profiles")!.owner).toBe("id");
    expect(EXPORT_TABLES.every((t) => t.order.length > 0)).toBe(true);
  });
});
