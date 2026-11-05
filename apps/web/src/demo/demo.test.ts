import { beforeEach, describe, expect, it } from "vitest";
import {
  completeGoal, completeHabit, createGoal, createHabit, exportMyData, fetchAchievements, fetchActiveBodyGoal, fetchActiveFocus, fetchApplications,
  fetchBodyPhotos, fetchCareItems, fetchCareLastDone, fetchChallenges, fetchDailyActivity, fetchDashboard, fetchDsaProblems, fetchDsaSummary,
  fetchFocusMinutes, fetchGoals, fetchHabits, fetchJournal, fetchMeals, fetchMealPhotos, fetchMeasurements, fetchMilestones, fetchMoodByDay,
  fetchMoodRecent, fetchPlacementTasks, fetchRoutines, fetchSleep, fetchSubjects, fetchTasks, fetchToday, fetchWaterByDay, fetchWaterDay,
  fetchWeighInStatus, fetchWeightLogs, fetchWorkouts, listAllPhotoFiles, logWeight, logWorkout, searchFoods, startFocus, completeFocus,
  addMeal, uncompleteHabit, claimChallenge, deleteMyAccount, DELETE_CONFIRMATION, setBodyGoal, getLifeLevel, fetchXpRules, fetchBodyRules, countFoods,
} from "@levelup/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEMO_EMAIL, DEMO_PASSWORD, createDemoClient } from "./client";
import { resetAllDemoData } from "./db";

let supabase: SupabaseClient;
let userId: string;

beforeEach(async () => {
  resetAllDemoData();
  supabase = createDemoClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: DEMO_PASSWORD });
  expect(error).toBeNull();
  userId = data.user!.id;
});

describe("demo backend: sample account", () => {
  it("signs in, rejects a wrong password, and starts signed out after sign-out", async () => {
    const bad = await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: "nope" });
    expect(bad.error?.message).toBe("Invalid login credentials");
    await supabase.auth.signOut();
    expect((await supabase.auth.getUser()).data.user).toBeNull();
    const r = await supabase.from("habits").select("*");
    expect(r.error?.code).toBe("42501"); // signed out: no data at all
  });

  it("loads a realistic dashboard with the NO GOON CHALLENGE streak", async () => {
    const d = await fetchDashboard(supabase, userId);
    expect(d.profile?.display_name).toBe("Alex");
    expect(getLifeLevel(d.totalXp).level).toBeGreaterThanOrEqual(5);
    const ng = d.habits.find((h) => h.habit.title === "No goon challenge")!;
    expect(ng.streak).toBe(12);
    expect(ng.doneToday).toBe(false);
    expect(d.bodyLevel?.level).toBeGreaterThanOrEqual(2);
    expect(d.latestWeight?.weight_kg).toBe(79.1);
    expect(d.todaySteps).toBe(4310);
    expect(d.todayNutrition.entries).toBeGreaterThan(0);
    expect(d.weekSteps.length).toBeGreaterThan(0);
  });

  it("every module's read API returns real data without errors", async () => {
    const today = await fetchToday(supabase, userId);
    const checks: [string, () => Promise<unknown>, (v: any) => number][] = [
      ["habits", () => fetchHabits(supabase, userId), (v) => v.length],
      ["goals", () => fetchGoals(supabase, userId), (v) => v.length],
      ["workouts", () => fetchWorkouts(supabase, userId, today), (v) => v.length],
      ["weights", () => fetchWeightLogs(supabase, userId, today), (v) => v.length],
      ["measurements", () => fetchMeasurements(supabase, userId, today), (v) => v.length],
      ["meals", () => fetchMeals(supabase, userId, today), (v) => v.length],
      ["meal photos", () => fetchMealPhotos(supabase, userId, today), (v) => v.length],
      ["body photos", async () => (await fetchBodyPhotos(supabase, userId)).photos, (v) => v.length],
      ["weigh-in status", () => fetchWeighInStatus(supabase), (v) => v.length],
      ["subjects", () => fetchSubjects(supabase, userId), (v) => v.length],
      ["tasks", () => fetchTasks(supabase, userId), (v) => v.length],
      ["focus minutes", () => fetchFocusMinutes(supabase, 14), (v) => v.length],
      ["dsa summary", () => fetchDsaSummary(supabase), (v) => v.length],
      ["dsa problems", async () => (await fetchDsaProblems(supabase, userId)).rows, (v) => v.length],
      ["placement", () => fetchPlacementTasks(supabase, userId), (v) => v.length],
      ["applications", () => fetchApplications(supabase, userId), (v) => v.length],
      ["sleep", () => fetchSleep(supabase, userId), (v) => v.length],
      ["water week", () => fetchWaterByDay(supabase, 7), (v) => v.length],
      ["water today", () => fetchWaterDay(supabase, userId, today), (v) => v.length],
      ["routines", async () => (await fetchRoutines(supabase, userId, today)).routines, (v) => v.length],
      ["mood", () => fetchMoodRecent(supabase, userId), (v) => v.length],
      ["mood by day", () => fetchMoodByDay(supabase, 14), (v) => v.length],
      ["journal", async () => (await fetchJournal(supabase, userId)).rows, (v) => v.length],
      ["care items", () => fetchCareItems(supabase, userId), (v) => v.length],
      ["care last done", async () => [...(await fetchCareLastDone(supabase))], (v) => v.length],
      ["achievements", () => fetchAchievements(supabase), (v) => v.length],
      ["challenges", () => fetchChallenges(supabase), (v) => v.length],
      ["daily activity", () => fetchDailyActivity(supabase, 30), (v) => v.length],
      ["xp rules", () => fetchXpRules(supabase), (v) => v.length],
    ];
    for (const [name, run, size] of checks) {
      const v = await run();
      expect(size(v), name).toBeGreaterThan(0);
    }
    expect(await countFoods(supabase)).toBeGreaterThan(3000);
    expect((await fetchBodyRules(supabase)).confirm_days).toBe(3);
    expect((await fetchActiveFocus(supabase, userId))).toBeNull();
  });

  it("BODY LEVEL comes from verified weigh-ins only, and the seeded week has a claimable challenge", async () => {
    const goal = await fetchActiveBodyGoal(supabase, userId);
    expect(goal?.unlocked).toBeGreaterThanOrEqual(1);
    const status = await fetchWeighInStatus(supabase);
    const kinds = new Set(status.map((s) => s.status));
    expect(kinds.has("verified")).toBe(true);
    expect(kinds.has("needs_photo") || kinds.has("awaiting_confirmation")).toBe(true);
    expect((await fetchMilestones(supabase, goal!.id)).length).toBe(goal!.unlocked);
    const ch = await fetchChallenges(supabase);
    expect(ch.find((c) => c.key === "week_focus")!.progress).toBeGreaterThanOrEqual(150);
    const claim = await claimChallenge(supabase, "week_focus");
    expect(claim.already_claimed).toBe(false);
    expect((await claimChallenge(supabase, "week_focus")).already_claimed).toBe(true);
  });
});

describe("demo backend: behaves like the real rules", () => {
  it("completing a habit awards XP once, uncompleting removes it, streak grows", async () => {
    const before = await fetchDashboard(supabase, userId);
    const ng = (await fetchHabits(supabase, userId)).find((h) => h.title === "No goon challenge")!;
    const r = await completeHabit(supabase, ng.id);
    expect(r.xp_awarded).toBe(10);
    expect((await completeHabit(supabase, ng.id)).xp_awarded).toBe(0); // idempotent
    const mid = await fetchDashboard(supabase, userId);
    expect(mid.totalXp).toBe(before.totalXp + 10);
    expect(mid.habits.find((h) => h.habit.id === ng.id)!.streak).toBe(13);
    await uncompleteHabit(supabase, ng.id);
    expect((await fetchDashboard(supabase, userId)).totalXp).toBe(before.totalXp);
  });

  it("creates habits and goals, completes a goal for XP, and enforces limits", async () => {
    await createHabit(supabase, userId, "Stretch");
    expect((await fetchHabits(supabase, userId)).some((h) => h.title === "Stretch")).toBe(true);
    await expect(createHabit(supabase, userId, "x".repeat(81))).rejects.toThrow(/check constraint/);
    await createGoal(supabase, userId, "Try the demo", null);
    const g = (await fetchGoals(supabase, userId)).find((x) => x.title === "Try the demo")!;
    const res = await completeGoal(supabase, g.id);
    expect(res.xp_awarded === 50 || res.xp_awarded === 0).toBe(true);
    await expect(createHabit(supabase, userId, "   ")).rejects.toThrow();
  });

  it("meal nutrition is snapshotted from the real food entry, never taken from the client", async () => {
    const [food] = await searchFoods(supabase, "banana raw", 3);
    expect(food.description.toLowerCase()).toContain("banana");
    const today = await fetchToday(supabase, userId);
    await addMeal(supabase, userId, { day: today, mealType: "snack", foodId: food.fdc_id, grams: 200 });
    const meals = await fetchMeals(supabase, userId, today);
    const m = meals.find((x) => x.food_id === food.fdc_id && x.grams === 200)!;
    expect(m.kcal).toBe(Math.round(food.kcal_100g * 2 * 10) / 10);
    expect(m.foods?.description).toBe(food.description);
    const forged = await supabase.from("meal_logs").insert({ user_id: userId, day: today, meal_type: "snack", food_id: food.fdc_id, grams: 100, kcal: 1 }).select().single();
    expect((forged.data as any).kcal).toBe(Math.round(food.kcal_100g * 10) / 10); // forged kcal overwritten
  });

  it("workout XP: only today, 10+ minutes, capped per 24 hours", async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push((await logWorkout(supabase, { kind: "cardio", title: "Run " + i, duration_min: 30 })).xp_awarded);
    expect(results.filter((x) => x > 0).length).toBeLessThanOrEqual(2); // 40 XP daily cap, 20 each
    expect((await logWorkout(supabase, { kind: "cardio", title: "Short", duration_min: 5 })).xp_awarded).toBe(0);
  });

  it("weigh-in plausibility guard rejects an impossible jump", async () => {
    await expect(logWeight(supabase, await fetchToday(supabase, userId), 40)).rejects.toThrow(/Please check the number/);
  });

  it("a new goal needs a fresh weigh-in and a safe target", async () => {
    await expect(setBodyGoal(supabase, 30, 1)).rejects.toThrow();
    await expect(setBodyGoal(supabase, 50, 1)).rejects.toThrow(/BMI below 18.5/);
    await setBodyGoal(supabase, 75, 1);
    expect((await fetchActiveBodyGoal(supabase, userId))?.target_weight_kg).toBe(75);
    expect((await fetchActiveBodyGoal(supabase, userId))?.unlocked).toBe(0); // a new goal starts at BODY LEVEL 1
  });

  it("focus session: fast-forwarded, completes, pays XP, cannot be double-claimed", async () => {
    const subjects = await fetchSubjects(supabase, userId);
    const s = await startFocus(supabase, 25, subjects[0].id, null);
    await expect(startFocus(supabase, 25, null, null)).rejects.toThrow(/already have a focus session/);
    await new Promise((r) => setTimeout(r, 10_500)); // about 10 seconds are left by design
    const done = await completeFocus(supabase, s.id);
    expect(done.credited_minutes).toBe(25);
    expect((await completeFocus(supabase, s.id)).already_completed).toBe(true);
  }, 20_000);

  it("food search matches INDB descriptions by word prefix and never returns USDA foods", async () => {
    const r = await searchFoods(supabase, "chicken curry", 10);
    expect(r.length).toBeGreaterThan(0);
    for (const f of r) {
      expect(f.description.toLowerCase()).toMatch(/chicken/);
      expect(f.fdc_id).toBeGreaterThanOrEqual(9_000_000);
    }
    expect(await searchFoods(supabase, "   ")).toEqual([]);
  });

  it("export covers every table and account deletion removes the demo account", async () => {
    const data = await exportMyData(supabase, userId);
    expect(Object.keys(data.tables).length).toBeGreaterThan(25);
    expect(data.tables.habits.length).toBe(7);
    expect((await listAllPhotoFiles(supabase, userId)).length).toBeGreaterThan(0);
    await deleteMyAccount(supabase, userId);
    expect((await supabase.auth.getUser()).data.user).toBeNull();
    expect((await supabase.auth.signInWithPassword({ email: DEMO_EMAIL, password: DEMO_PASSWORD })).error).toBeNull(); // sample is recreated
    expect(DELETE_CONFIRMATION).toBe("DELETE MY ACCOUNT");
  });

  it("a second demo account is isolated from the first and gets its own sample data", async () => {
    const first = await fetchHabits(supabase, userId);
    await supabase.auth.signOut();
    const up = await supabase.auth.signUp({ email: "kim@example.com", password: "abcdefg1", options: { data: { display_name: "Kim" } } });
    expect(up.error).toBeNull();
    const kimId = up.data.user!.id;
    const kim = await fetchHabits(supabase, kimId);
    expect(kim.length).toBe(first.length);
    expect(kim.every((h) => h.user_id === kimId)).toBe(true);
    const own = await supabase.from("habits").insert({ user_id: userId, title: "Sneaky" });
    expect(own.error?.code).toBe("42501"); // cannot write as another user
    expect((await supabase.auth.signUp({ email: "KIM@example.com", password: "abcdefg1" })).error?.message).toBe("User already registered");
  });
});
