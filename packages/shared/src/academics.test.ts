import { describe, expect, it } from "vitest";
import {
  bucketTasks,
  careStatus,
  daysUntil,
  escapeLike,
  focusCanComplete,
  focusProgress,
  focusRemainingSeconds,
  formatClock,
  formatDuration,
  missingSuggestions,
  nextBreakMinutes,
  PLACEMENT_SUGGESTIONS,
  sleepStats,
  summarizeDsa,
  validateHttpUrl,
  validateOptionalInt,
  validateRequiredInt,
  validateRequiredText,
  validateWaterGoalMl,
  validateWaterMl,
  waterProgress,
  type StudyTask,
} from "./index";

describe("pomodoro timing comes from the server clock", () => {
  const started = "2026-03-01T10:00:00Z";
  const at = (min: number, sec = 0) => new Date(Date.parse(started) + (min * 60 + sec) * 1000);

  it("remaining seconds, progress and clock", () => {
    expect(focusRemainingSeconds(started, 25, at(0))).toBe(1500);
    expect(focusRemainingSeconds(started, 25, at(10))).toBe(900);
    expect(focusRemainingSeconds(started, 25, at(30))).toBe(0);
    expect(focusProgress(started, 25, at(0))).toBe(0);
    expect(focusProgress(started, 25, at(12, 30))).toBeCloseTo(0.5);
    expect(focusProgress(started, 25, at(40))).toBe(1);
    expect(formatClock(1500)).toBe("25:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(-3)).toBe("00:00");
  });

  it("can complete from 95% of the planned time, matching the server rule", () => {
    expect(focusCanComplete(started, 20, at(18, 59))).toBe(false);
    expect(focusCanComplete(started, 20, at(19, 0))).toBe(true);
    expect(focusCanComplete(started, 25, at(24))).toBe(true);
  });

  it("short break, with a long one after every fourth block", () => {
    expect([1, 2, 3, 4, 5, 8].map(nextBreakMinutes)).toEqual([5, 5, 5, 15, 5, 15]);
  });
});

describe("planner buckets", () => {
  const t = (id: string, due: string | null, done = false): StudyTask => ({
    id,
    subject_id: null,
    title: id,
    due_date: due,
    est_minutes: null,
    done_at: done ? "2026-03-01T00:00:00Z" : null,
    created_at: "",
  });

  it("splits tasks by due date and sorts them", () => {
    const b = bucketTasks(
      [t("late2", "2026-02-20"), t("late1", "2026-02-10"), t("now", "2026-03-10"), t("soon", "2026-03-12"), t("none", null), t("fin", "2026-03-01", true)],
      "2026-03-10",
    );
    expect(b.overdue.map((x) => x.id)).toEqual(["late1", "late2"]);
    expect(b.today.map((x) => x.id)).toEqual(["now"]);
    expect(b.upcoming.map((x) => x.id)).toEqual(["soon"]);
    expect(b.someday.map((x) => x.id)).toEqual(["none"]);
    expect(b.done.map((x) => x.id)).toEqual(["fin"]);
  });
});

describe("DSA summary and placement suggestions", () => {
  it("totals by status and difficulty and lists the least-practised topics first", () => {
    const s = summarizeDsa([
      { topic: "arrays", difficulty: "easy", status: "solved", n: 10 },
      { topic: "arrays", difficulty: "hard", status: "solved", n: "2" },
      { topic: "dp", difficulty: "medium", status: "solved", n: 1 },
      { topic: "dp", difficulty: "medium", status: "review", n: 4 },
      { topic: "graphs", difficulty: "hard", status: "attempted", n: 3 },
    ]);
    expect(s).toMatchObject({ solved: 13, attempted: 3, review: 4, byDifficulty: { easy: 10, medium: 1, hard: 2 } });
    expect(s.topicsByCoverage[s.topicsByCoverage.length - 1]).toEqual({ topic: "arrays", solved: 12 });
    expect(s.topicsByCoverage[0].solved).toBe(0);
    expect(summarizeDsa([]).solved).toBe(0);
  });

  it("only offers suggestions that are not already on the list", () => {
    expect(missingSuggestions([])).toHaveLength(PLACEMENT_SUGGESTIONS.length);
    const have = [{ category: PLACEMENT_SUGGESTIONS[0].category, title: PLACEMENT_SUGGESTIONS[0].title }];
    expect(missingSuggestions(have)).toHaveLength(PLACEMENT_SUGGESTIONS.length - 1);
    expect(missingSuggestions(PLACEMENT_SUGGESTIONS.map((s) => ({ ...s })))).toEqual([]);
  });

  it("days until a date", () => {
    expect(daysUntil("2026-03-13", "2026-03-10")).toBe(3);
    expect(daysUntil("2026-03-08", "2026-03-10")).toBe(-2);
    expect(daysUntil(null, "2026-03-10")).toBeNull();
  });
});

describe("sleep, water, self-care", () => {
  it("formats durations", () => {
    expect(formatDuration(450)).toBe("7h 30m");
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(480)).toBe("8h 00m");
  });

  it("sleep stats: averages, quality and bedtime regularity across midnight", () => {
    expect(sleepStats([]).nights).toBe(0);
    const logs = [
      { slept_at: "2026-03-01T23:30:00Z", duration_min: 480, quality: 4 },
      { slept_at: "2026-03-03T00:30:00Z", duration_min: 420, quality: null },
      { slept_at: "2026-03-03T23:30:00Z", duration_min: 450, quality: 5 },
    ];
    const s = sleepStats(logs, "UTC");
    expect(s).toMatchObject({ nights: 3, avgMinutes: 450, avgQuality: 4.5 });
    expect(s.bedtimeSpreadMin).toBeLessThan(60);
    expect(sleepStats(logs.slice(0, 2), "UTC").bedtimeSpreadMin).toBeNull();
  });

  it("water progress", () => {
    expect(waterProgress(1000, 2000)).toBe(0.5);
    expect(waterProgress(5000, 2000)).toBe(1);
    expect(waterProgress(500, null)).toBe(0);
  });

  it("care status: due once the interval has passed", () => {
    const daily = { every_days: 1 };
    const weekly = { every_days: 7 };
    expect(careStatus(daily, null, "2026-03-10")).toMatchObject({ state: "never" });
    expect(careStatus(daily, "2026-03-10", "2026-03-10")).toMatchObject({ state: "done_today" });
    expect(careStatus(daily, "2026-03-09", "2026-03-10")).toMatchObject({ state: "due", daysSince: 1 });
    expect(careStatus(weekly, "2026-03-07", "2026-03-10")).toMatchObject({ state: "upcoming", dueInDays: 4 });
    expect(careStatus(weekly, "2026-03-03", "2026-03-10")).toMatchObject({ state: "due" });
  });

  it("search text is matched literally", () => {
    expect(escapeLike("100%_done\\")).toBe("100\\%\\_done\\\\");
    expect(escapeLike("plain")).toBe("plain");
  });
});

describe("phase 5 validation", () => {
  it("text, whole numbers, links and water", () => {
    expect(validateRequiredText("Name", "  ", 60)).toMatch(/required/);
    expect(validateRequiredText("Name", "x".repeat(61), 60)).toMatch(/60/);
    expect(validateRequiredText("Name", "ok", 60)).toBeNull();
    expect(validateOptionalInt("Minutes", "", 1, 600)).toEqual({ value: null, error: null });
    expect(validateOptionalInt("Minutes", "30", 1, 600).value).toBe(30);
    for (const bad of ["0", "601", "2.5", "x"]) expect(validateOptionalInt("Minutes", bad, 1, 600).error, bad).toBeTruthy();
    expect(validateRequiredInt("Planned", "", 5, 120).error).toMatch(/required/);
    expect(validateHttpUrl("")).toBeNull();
    expect(validateHttpUrl("https://leetcode.com/problems/two-sum")).toBeNull();
    for (const bad of ["javascript:alert(1)", "ftp://x.com", "https://a b.com", "leetcode.com"]) expect(validateHttpUrl(bad), bad).toBeTruthy();
    expect(validateHttpUrl("https://x.com/" + "a".repeat(300))).toMatch(/300/);
    expect(validateWaterMl("250").value).toBe(250);
    for (const bad of ["5", "5001", ""]) expect(validateWaterMl(bad).error, bad).toBeTruthy();
    expect(validateWaterGoalMl("2500").value).toBe(2500);
    expect(validateWaterGoalMl("100").error).toBeTruthy();
  });
});
