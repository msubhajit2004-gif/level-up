import { describe, expect, it } from "vitest";
import {
  addDays,
  calorieProgress,
  macroEnergyShare,
  scaleNutrition,
  sumNutrition,
  validateCalorieGoal,
  validateGrams,
  validateMeasurementCm,
  validatePhoto,
  validateWeightKg,
  validateWorkout,
  buildDashboardData,
  computeStreak,
  daysEndingAt,
  describeXpResult,
  getLifeLevel,
  isValidISODate,
  stepProgress,
  todayInTimeZone,
  todayISO,
  validateGoalTitle,
  validateHabitTitle,
  validatePassword,
  validateSignIn,
  validateSignUp,
  validateTargetDate,
  xpRequiredForLevel,
  type Goal,
  type Habit,
} from "./index";

describe("life level", () => {
  it("starts at level 1 with 0 xp", () => {
    const l = getLifeLevel(0);
    expect(l.level).toBe(1);
    expect(l.progress).toBe(0);
  });
  it("thresholds", () => {
    expect(xpRequiredForLevel(2)).toBe(100);
    expect(getLifeLevel(99).level).toBe(1);
    expect(getLifeLevel(100).level).toBe(2);
    expect(getLifeLevel(399).level).toBe(2);
    expect(getLifeLevel(400).level).toBe(3);
  });
  it("progress within a level", () => {
    const l = getLifeLevel(250);
    expect(l.xpIntoLevel).toBe(150);
    expect(l.xpForNextLevel).toBe(300);
    expect(l.progress).toBeCloseTo(0.5);
  });
  it("handles bad input", () => {
    expect(getLifeLevel(-5).level).toBe(1);
    expect(getLifeLevel(NaN).level).toBe(1);
  });
});

describe("validation", () => {
  it("password rules", () => {
    expect(validatePassword("short1")).toMatch(/8/);
    expect(validatePassword("allletters")).toMatch(/number/);
    expect(validatePassword("abcdefg1")).toBeNull();
  });
  it("sign up / sign in", () => {
    expect(validateSignUp({ email: "bad", password: "x", displayName: "" })).toHaveLength(3);
    expect(validateSignUp({ email: "a@b.co", password: "abcdefg1", displayName: "Sam" })).toEqual([]);
    expect(validateSignIn({ email: "a@b.co", password: "" })).toHaveLength(1);
  });
  it("habit and goal titles", () => {
    expect(validateHabitTitle("   ")).toMatch(/required/);
    expect(validateHabitTitle("x".repeat(81))).toMatch(/80/);
    expect(validateHabitTitle("Read")).toBeNull();
    expect(validateGoalTitle("")).toMatch(/required/);
    expect(validateGoalTitle("x".repeat(121))).toMatch(/120/);
    expect(validateGoalTitle("Run 5k")).toBeNull();
  });
  it("target dates", () => {
    expect(validateTargetDate("")).toBeNull();
    expect(validateTargetDate("2026-12-31")).toBeNull();
    expect(validateTargetDate("2026-02-30")).toMatch(/YYYY-MM-DD/);
    expect(validateTargetDate("31/12/2026")).toMatch(/YYYY-MM-DD/);
  });
});

describe("dates", () => {
  it("validates real calendar dates", () => {
    expect(isValidISODate("2024-02-29")).toBe(true);
    expect(isValidISODate("2026-02-29")).toBe(false);
    expect(isValidISODate("2026-13-01")).toBe(false);
    expect(isValidISODate("nope")).toBe(false);
  });
  it("addDays crosses month, year and leap boundaries", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(() => addDays("bad", 1)).toThrow();
  });
  it("daysEndingAt returns n ascending days ending today", () => {
    expect(daysEndingAt("2026-03-02", 3)).toEqual(["2026-02-28", "2026-03-01", "2026-03-02"]);
  });
});

describe("streak", () => {
  const today = "2026-03-10";
  it("is 0 with no completions", () => expect(computeStreak([], today)).toBe(0));
  it("counts consecutive days ending today", () => {
    expect(computeStreak(["2026-03-10", "2026-03-09", "2026-03-08"], today)).toBe(3);
  });
  it("stays alive when today is not done yet but yesterday was", () => {
    expect(computeStreak(["2026-03-09", "2026-03-08"], today)).toBe(2);
  });
  it("breaks after a missed day", () => {
    expect(computeStreak(["2026-03-08", "2026-03-07"], today)).toBe(0);
    expect(computeStreak(["2026-03-10", "2026-03-08", "2026-03-07"], today)).toBe(1);
  });
  it("ignores duplicates and order", () => {
    expect(computeStreak(["2026-03-08", "2026-03-10", "2026-03-09", "2026-03-09"], today)).toBe(3);
  });
  it("works across month boundaries", () => {
    expect(computeStreak(["2026-03-01", "2026-02-28", "2026-02-27"], "2026-03-01")).toBe(3);
  });
});

describe("timezone", () => {
  const t = new Date("2026-03-01T23:30:00Z");
  it("same instant, different local dates", () => {
    expect(todayInTimeZone("Pacific/Kiritimati", t)).toBe("2026-03-02");
    expect(todayInTimeZone("Asia/Kolkata", t)).toBe("2026-03-02");
    expect(todayInTimeZone("UTC", t)).toBe("2026-03-01");
    expect(todayInTimeZone("America/New_York", t)).toBe("2026-03-01");
    expect(todayInTimeZone("Pacific/Pago_Pago", t)).toBe("2026-03-01");
  });
  it("crosses the year boundary correctly", () => {
    expect(todayInTimeZone("America/Los_Angeles", new Date("2026-01-01T00:30:00Z"))).toBe("2025-12-31");
  });
  it("is correct around a DST change", () => {
    expect(todayInTimeZone("America/New_York", new Date("2026-03-08T06:30:00Z"))).toBe("2026-03-08");
    expect(todayInTimeZone("America/New_York", new Date("2026-03-08T07:30:00Z"))).toBe("2026-03-08");
    expect(todayInTimeZone("America/New_York", new Date("2026-11-01T05:30:00Z"))).toBe("2026-11-01");
  });
  it("falls back to the device date for an unknown timezone", () => {
    expect(todayInTimeZone("Mars/Base", t)).toBe(todayISO(t));
  });
});

describe("xp messages", () => {
  it("covers awarded, already-completed and capped", () => {
    expect(describeXpResult({ already_completed: false, xp_awarded: 10 }, "habit")).toEqual({ kind: "success", message: "+10 XP" });
    expect(describeXpResult({ already_completed: true, xp_awarded: 0 }, "goal").message).toMatch(/already/);
    const capped = describeXpResult({ already_completed: false, xp_awarded: 0 }, "habit");
    expect(capped.kind).toBe("info");
    expect(capped.message).toMatch(/cap/);
  });
});

describe("dashboard", () => {
  const today = "2026-03-10";
  const habit = (id: string, archived = false): Habit => ({
    id, user_id: "u", title: id, created_at: "", archived_at: archived ? "2026-01-01" : null,
  });
  const goal = (id: string, done = false): Goal => ({
    id, user_id: "u", title: id, target_date: null, completed_at: done ? "2026-03-01" : null, created_at: "",
  });

  it("stepProgress caps at 1 and handles null", () => {
    expect(stepProgress(null, 8000)).toBe(0);
    expect(stepProgress(4000, 8000)).toBe(0.5);
    expect(stepProgress(20000, 8000)).toBe(1);
  });

  it("builds empty data without inventing values", () => {
    const d = buildDashboardData({ profile: null, today, totalXp: 0, activeGoals: [], completedGoalsCount: 0, habits: [], completions: [], stepRows: [], mealRows: [], latestWeight: null, bodyGoal: null, unlockedMilestones: 0 });
    expect(d.totalXp).toBe(0);
    expect(d.habits).toEqual([]);
    expect(d.todaySteps).toBeNull();
    expect(d.weekSteps).toHaveLength(7);
    expect(d.weekSteps.at(-1)?.day).toBe(today);
    expect(d.weekSteps.every((w) => w.steps === 0)).toBe(true);
  });

  it("aggregates goals, steps and server-provided XP total", () => {
    const d = buildDashboardData({
      profile: null, today, totalXp: 35,
      activeGoals: [goal("a", false)],
      completedGoalsCount: 1234, // server-side count, deliberately above PostgREST's 1000-row page
      habits: [], completions: [],
      stepRows: [{ day: today, steps: 4321 }],
      mealRows: [],
      latestWeight: null,
      bodyGoal: null,
      unlockedMilestones: 0,
    });
    expect(d.totalXp).toBe(35);
    expect(d.activeGoals).toHaveLength(1);
    expect(d.completedGoalsCount).toBe(1234);
    expect(d.todaySteps).toBe(4321);
    expect(d.todayStepsSource).toBe("manual");
  });

  it("computes per-habit doneToday and streak, hiding archived habits", () => {
    const d = buildDashboardData({
      profile: null, today, totalXp: 0, activeGoals: [], completedGoalsCount: 0, stepRows: [], mealRows: [], latestWeight: null, bodyGoal: null, unlockedMilestones: 0,
      habits: [habit("read"), habit("gym"), habit("old", true)],
      completions: [
        { habit_id: "read", day: "2026-03-10" },
        { habit_id: "read", day: "2026-03-09" },
        { habit_id: "gym", day: "2026-03-09" },
        { habit_id: "old", day: "2026-03-10" },
      ],
    });
    expect(d.habits.map((h) => h.habit.id)).toEqual(["read", "gym"]);
    expect(d.habits[0]).toMatchObject({ doneToday: true, streak: 2 });
    expect(d.habits[1]).toMatchObject({ doneToday: false, streak: 1 });
  });
});

describe("nutrition math", () => {
  const egg = { kcal_100g: 143, protein_100g: 12.56, carbs_100g: 0.72, fat_100g: 9.51 };
  it("scales per-100g values to grams, rounded to 0.1 like the database trigger", () => {
    expect(scaleNutrition(egg, 100)).toEqual({ kcal: 143, protein_g: 12.6, carbs_g: 0.7, fat_g: 9.5 });
    expect(scaleNutrition(egg, 150)).toEqual({ kcal: 214.5, protein_g: 18.8, carbs_g: 1.1, fat_g: 14.3 });
    expect(scaleNutrition(egg, 0.1).kcal).toBe(0.1);
  });
  it("sums stored values and counts entries; empty is all zero", () => {
    expect(sumNutrition([])).toEqual({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, entries: 0 });
    const t = sumNutrition([
      { kcal: 214.5, protein_g: 18.8, carbs_g: 1.1, fat_g: 14.3 },
      { kcal: 100.2, protein_g: 0.1, carbs_g: 25, fat_g: 0.2 },
    ]);
    expect(t).toEqual({ kcal: 314.7, protein_g: 18.9, carbs_g: 26.1, fat_g: 14.5, entries: 2 });
  });
  it("tolerates numeric strings from the API", () => {
    expect(sumNutrition([{ kcal: "10.5" as unknown as number, protein_g: 1, carbs_g: 1, fat_g: 1 }]).kcal).toBe(10.5);
  });
  it("calorie progress caps and handles missing goals", () => {
    expect(calorieProgress(1000, 2000)).toBe(0.5);
    expect(calorieProgress(5000, 2000)).toBe(1);
    expect(calorieProgress(1000, null)).toBe(0);
    expect(calorieProgress(1000, 0)).toBe(0);
  });
  it("macro energy share is null with nothing logged, else sums to 1", () => {
    expect(macroEnergyShare({ protein_g: 0, carbs_g: 0, fat_g: 0 })).toBeNull();
    const m = macroEnergyShare({ protein_g: 25, carbs_g: 50, fat_g: 10 })!;
    expect(m.protein + m.carbs + m.fat).toBeCloseTo(1);
    expect(m.carbs).toBeCloseTo(200 / 390);
  });
});

describe("phase 3 validation (mirrors database constraints)", () => {
  it("weight", () => {
    expect(validateWeightKg("80.456").value).toBe(80.46);
    expect(validateWeightKg("80,5").value).toBe(80.5);
    for (const bad of ["", "abc", "19.9", "500.1", "-3"]) expect(validateWeightKg(bad).error, bad).toBeTruthy();
  });
  it("measurements are optional but bounded", () => {
    expect(validateMeasurementCm("")).toEqual({ value: null, error: null });
    expect(validateMeasurementCm("82.55").value).toBe(82.6);
    for (const bad of ["x", "4.9", "300.1"]) expect(validateMeasurementCm(bad).error, bad).toBeTruthy();
  });
  it("grams", () => {
    expect(validateGrams("150").value).toBe(150);
    expect(validateGrams("0.1").value).toBe(0.1);
    for (const bad of ["", "0", "-1", "5000.1", "x"]) expect(validateGrams(bad).error, bad).toBeTruthy();
  });
  it("calorie goal", () => {
    expect(validateCalorieGoal("2200").value).toBe(2200);
    for (const bad of ["799", "10001", "2200.5", ""]) expect(validateCalorieGoal(bad).error, bad).toBeTruthy();
  });
  it("workout", () => {
    expect(validateWorkout({ title: " Run ", duration: "30", notes: "" }).value).toEqual({ title: "Run", duration_min: 30, notes: null });
    expect(validateWorkout({ title: "", duration: "0", notes: "n".repeat(501) }).errors.map((e) => e.field)).toEqual(["title", "duration", "notes"]);
    expect(validateWorkout({ title: "x", duration: "30.5", notes: "" }).errors).toHaveLength(1);
  });
  it("photos: type and size", () => {
    expect(validatePhoto("image/jpeg", 1000)).toBeNull();
    expect(validatePhoto("IMAGE/PNG", 1000)).toBeNull();
    expect(validatePhoto("image/gif", 1000)).toMatch(/JPEG/);
    expect(validatePhoto("text/html", 1000)).toMatch(/JPEG/);
    expect(validatePhoto("image/jpeg", 0)).toMatch(/empty/);
    expect(validatePhoto("image/jpeg", 10 * 1024 * 1024 + 1)).toMatch(/10 MB/);
  });
});
