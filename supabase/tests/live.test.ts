import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  claimChallenge,
  deleteAllPhotoFiles,
  deleteMyAccount,
  fetchAchievements,
  fetchChallenges,
  fetchDailyActivity,
  refreshAchievements,
  updateDisplayName,
  uploadBodyPhoto as uploadBodyPhotoForDelete,
  syncHealthSteps,
  PLACEMENT_SUGGESTIONS,
  abandonFocus,
  addPlacementTasks,
  addWater,
  completeFocus,
  createCareItem,
  createDsa,
  createJournal,
  createSubject,
  createTask,
  fetchActiveFocus,
  fetchCareLastDone,
  fetchDsaSummary,
  fetchFocusMinutes,
  fetchJournal,
  fetchMoodByDay,
  fetchPlacementTasks,
  fetchSubjects,
  fetchWaterByDay,
  fetchWaterDay,
  logSleep,
  setCareDone,
  startFocus,
  addDays,
  archiveBodyGoal,
  deleteBodyPhoto,
  fetchActiveBodyGoal,
  fetchBodyPhotos,
  fetchBodyRules,
  fetchMilestones,
  fetchWeighInStatus,
  saveBodyProfile,
  setBodyGoal,
  uploadBodyPhoto,
  addMeal,
  completeGoal,
  completeHabit,
  countFoods,
  createHabit,
  deleteMealPhoto,
  deleteWorkout,
  fetchDashboard,
  fetchMealPhotos,
  fetchMeals,
  fetchToday,
  fetchWeightLogs,
  fetchWorkouts,
  fetchXpRules,
  logMeasurements,
  logTodaySteps,
  logWeight,
  logWorkout,
  searchFoods,
  setTimezone,
  uncompleteHabit,
  updateStepGoal,
  uploadMealPhoto,
} from "@levelup/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkAnonKey, checkProjectUrl } from "./keycheck";

/**
 * LIVE end-to-end verification against a real Supabase project (auth, PostgREST, RLS, storage).
 * Skipped unless SUPABASE_URL and SUPABASE_ANON_KEY are set. Run: npm run test:live
 *
 * Requirements: migrations applied, and "Confirm email" DISABLED for the run (otherwise sign-up
 * returns no session). Creates two throwaway users (cannot delete them without the service-role
 * key, which this repo deliberately never uses): remove them in Dashboard > Authentication > Users.
 */
const URL = process.env.SUPABASE_URL ?? "";
const KEY = process.env.SUPABASE_ANON_KEY ?? "";
const DOMAIN = process.env.SMOKE_EMAIL_DOMAIN ?? "example.com";
const enabled = Boolean(URL && KEY);

if (enabled) {
  // Refuse to run with a secret key: it would bypass RLS and make every security assertion below meaningless.
  const verdict = checkAnonKey(KEY);
  if (!verdict.ok) throw new Error(`Refusing to run the live tests: ${verdict.reason}`);
  const urlVerdict = checkProjectUrl(URL);
  if (!urlVerdict.ok) throw new Error(`Refusing to run the live tests: ${urlVerdict.reason}`);
}

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0),
);

const newClient = () => createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function makeUser(tag: string, displayName: string) {
  const client = newClient();
  const email = `levelup-smoke-${Date.now()}-${tag}@${DOMAIN}`;
  const password = "Sm0ke-test-pass";
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName } },
  });
  if (error) throw new Error(`signUp failed: ${error.message}`);
  if (!data.session || !data.user)
    throw new Error('No session returned: disable "Confirm email" in Authentication > Providers > Email for this run.');
  return { client, id: data.user.id, email, password };
}

describe.skipIf(!enabled)("LIVE Supabase verification", () => {
  let a: { client: SupabaseClient; id: string };
  let b: { client: SupabaseClient; id: string };
  let aGoalId: string;

  beforeAll(async () => {
    a = await makeUser("a", "Alice Smoke");
    b = await makeUser("b", "Bob Smoke");
  }, 30_000);

  // Cleanup removes the throwaway users with the real account-deletion path. Failures are collected and re-thrown so a broken
  // deletion is reported, never hidden.
  afterAll(async () => {
    if (!a) return;
    const failures: string[] = [];
    for (const [name, u] of [["A", a], ["B", b]] as const) {
      try {
        await deleteMyAccount(u.client, u.id);
      } catch (e) {
        failures.push(`user ${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (failures.length) throw new Error(`Account deletion failed during cleanup (delete these users in the dashboard): ${failures.join("; ")}`);
  }, 60_000);

  it("signup trigger created profiles with display names", async () => {
    const r = await a.client.from("profiles").select("*");
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
    expect(r.data![0]).toMatchObject({ id: a.id, display_name: "Alice Smoke", daily_step_goal: 8000 });
  });

  it("new account dashboard is genuinely empty (no fake data)", async () => {
    const d = await fetchDashboard(a.client, a.id);
    expect(d.totalXp).toBe(0);
    expect(d.activeGoals).toHaveLength(0);
    expect(d.todaySteps).toBeNull();
    expect(d.weekSteps.every((w) => w.steps === 0)).toBe(true);
  });

  it("log steps (twice = upsert) and set goal via the apps' own functions", async () => {
    const { today } = await fetchDashboard(a.client, a.id);
    await logTodaySteps(a.client, 3000, today);
    await logTodaySteps(a.client, 5000, today);
    await updateStepGoal(a.client, a.id, 10000);
    const d = await fetchDashboard(a.client, a.id);
    expect(d.todaySteps).toBe(5000);
    expect(d.profile?.daily_step_goal).toBe(10000);
  });

  it("goals appear in the dashboard", async () => {
    const ins = await a.client.from("goals").insert({ user_id: a.id, title: "Alice goal" }).select().single();
    expect(ins.error).toBeNull();
    aGoalId = ins.data!.id;
    expect((await fetchDashboard(a.client, a.id)).activeGoals).toHaveLength(1);
  });

  it("user B sees none of user A's data", async () => {
    const d = await fetchDashboard(b.client, b.id);
    expect(d.profile?.display_name).toBe("Bob Smoke");
    expect(d.activeGoals).toHaveLength(0);
    expect(d.todaySteps).toBeNull();
    expect((await b.client.from("profiles").select("*").eq("id", a.id)).data).toEqual([]);
    expect((await b.client.from("goals").select("*").eq("id", aGoalId)).data).toEqual([]);
    expect((await b.client.from("daily_steps").select("*").eq("user_id", a.id)).data).toEqual([]);
  });

  it("user B cannot write to or modify A's data", async () => {
    const ins = await b.client.from("goals").insert({ user_id: a.id, title: "injected" });
    expect(ins.error).not.toBeNull();
    const upd = await b.client.from("goals").update({ title: "pwned" }).eq("id", aGoalId).select();
    expect(upd.data ?? []).toEqual([]);
    const del = await b.client.from("goals").delete().eq("id", aGoalId).select();
    expect(del.data ?? []).toEqual([]);
    const stillThere = await a.client.from("goals").select("title").eq("id", aGoalId).single();
    expect(stillThere.data?.title).toBe("Alice goal");
    // Steps can no longer be written directly at all, for anyone.
    const steps = await b.client.from("daily_steps").upsert({ user_id: a.id, day: "2020-01-01", steps: 1 });
    expect(steps.error).not.toBeNull();
  });

  it("clients cannot forge XP", async () => {
    const r = await a.client.from("xp_events").insert({ user_id: a.id, amount: 999999, source: "forged" });
    expect(r.error).not.toBeNull();
    expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(0);
  });

  it("unauthenticated client gets no data", async () => {
    const anon = newClient();
    const r = await anon.from("goals").select("*");
    expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    const p = await anon.from("profiles").select("*");
    expect(p.error !== null || (p.data ?? []).length === 0).toBe(true);
  });

  it("photo storage: own folder only, images only, private bucket", async () => {
    const up = await a.client.storage.from("private-photos").upload(`${a.id}/front.png`, PNG, { contentType: "image/png" });
    expect(up.error).toBeNull();

    const other = await a.client.storage.from("private-photos").upload(`${b.id}/x.png`, PNG, { contentType: "image/png" });
    expect(other.error).not.toBeNull();

    const html = await a.client.storage
      .from("private-photos")
      .upload(`${a.id}/evil.html`, new Blob(["<script>1</script>"]), { contentType: "text/html" });
    expect(html.error).not.toBeNull();

    const bRead = await b.client.storage.from("private-photos").download(`${a.id}/front.png`);
    expect(bRead.error).not.toBeNull();
    const bSigned = await b.client.storage.from("private-photos").createSignedUrl(`${a.id}/front.png`, 60);
    expect(bSigned.error).not.toBeNull();

    const aRead = await a.client.storage.from("private-photos").download(`${a.id}/front.png`);
    expect(aRead.error).toBeNull();

    const publicUrl = a.client.storage.from("private-photos").getPublicUrl(`${a.id}/front.png`).data.publicUrl;
    expect((await fetch(publicUrl)).ok).toBe(false);
  });

  // ---------------------------------------------------------------- Phase 2 (migration 0003)
  describe("Phase 2: habits, goals, XP", () => {
    let habitId: string;

    it("xp_rules are readable and timezone can be set (bad zones rejected)", async () => {
      const rules = await fetchXpRules(a.client);
      expect(rules.map((r) => r.source)).toEqual(["goal", "habit"]);
      await setTimezone(a.client, "Asia/Kolkata");
      expect((await fetchDashboard(a.client, a.id)).profile?.timezone).toBe("Asia/Kolkata");
      await expect(setTimezone(a.client, "Mars/Base")).rejects.toThrow(/unknown timezone/);
    });

    it("create habit, complete it: +XP once, idempotent, streak and total update", async () => {
      await createHabit(a.client, a.id, "Read");
      habitId = (await fetchDashboard(a.client, a.id)).habits[0].habit.id;

      expect(await completeHabit(a.client, habitId)).toMatchObject({ already_completed: false, xp_awarded: 10 });
      expect(await completeHabit(a.client, habitId)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      const d = await fetchDashboard(a.client, a.id);
      expect(d.totalXp).toBe(10);
      expect(d.habits[0]).toMatchObject({ doneToday: true, streak: 1 });
    });

    it("uncomplete removes the XP again", async () => {
      await uncompleteHabit(a.client, habitId);
      const d = await fetchDashboard(a.client, a.id);
      expect(d.totalXp).toBe(0);
      expect(d.habits[0].doneToday).toBe(false);
    });

    it("complete a goal: +50 XP once", async () => {
      expect(await completeGoal(a.client, aGoalId)).toMatchObject({ already_completed: false, xp_awarded: 50 });
      expect(await completeGoal(a.client, aGoalId)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      const d = await fetchDashboard(a.client, a.id);
      expect(d.totalXp).toBe(50);
      expect(d.completedGoalsCount).toBe(1);
    });

    it("user B cannot complete or undo A's habit or goal", async () => {
      await expect(completeHabit(b.client, habitId)).rejects.toThrow(/not found/);
      await expect(uncompleteHabit(b.client, habitId)).rejects.toThrow(/not found/);
      await expect(completeGoal(b.client, aGoalId)).rejects.toThrow(/not found/);
      expect((await fetchDashboard(b.client, b.id)).totalXp).toBe(0);
    });

    it("clients cannot bypass the RPCs", async () => {
      const fresh = await a.client.from("goals").insert({ user_id: a.id, title: "fresh" }).select().single();
      expect(fresh.error).toBeNull();
      const direct = await a.client.from("goals").update({ completed_at: new Date().toISOString() }).eq("id", fresh.data!.id);
      expect(direct.error).not.toBeNull();
      const comp = await a.client.from("habit_completions").insert({ habit_id: habitId, user_id: a.id, day: "2020-01-01" });
      expect(comp.error).not.toBeNull();
      const award = await a.client.rpc("award_xp", { p_user: a.id, p_source: "goal" });
      expect(award.error).not.toBeNull();
      expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(50);
    });

    it("anonymous callers cannot use the RPCs", async () => {
      const anon = newClient();
      expect((await anon.rpc("complete_habit", { p_habit_id: habitId })).error).not.toBeNull();
      expect((await anon.rpc("get_total_xp")).error).not.toBeNull();
    });
  });
  // ---------------------------------------------------------------- Phase 3 (migration 0004 + food import)
  describe("Phase 3: fitness + nutrition", () => {
    let today: string;
    let eggId: number;
    let mealId: string;

    it("the food database has been imported (run supabase/seed/foods/*.sql if this fails)", async () => {
      expect(await countFoods(a.client)).toBeGreaterThan(7000);
      today = await fetchToday(a.client, a.id);
    });

    it("search returns real foods and survives hostile input", async () => {
      const chicken = await searchFoods(a.client, "chicken breast");
      expect(chicken.length).toBeGreaterThan(3);
      expect(chicken[0].description.toLowerCase()).toMatch(/chicken/);
      for (const bad of ["", "&&&", "a:*b", "'); drop table foods;--", "jalapeño"]) {
        await expect(searchFoods(a.client, bad)).resolves.toBeInstanceOf(Array);
      }
      expect(await countFoods(a.client)).toBeGreaterThan(7000);
      eggId = (await searchFoods(a.client, "egg whole raw fresh"))[0].fdc_id;
    });

    it("meal log snapshots nutrition from the food; client-supplied values are rejected", async () => {
      await addMeal(a.client, a.id, { day: today, mealType: "breakfast", foodId: eggId, grams: 150 });
      const meals = await fetchMeals(a.client, a.id, today);
      expect(meals).toHaveLength(1);
      mealId = meals[0].id;
      expect(meals[0].foods?.description).toBeTruthy();
      const food = (await a.client.from("foods").select("kcal_100g").eq("fdc_id", eggId).single()).data!;
      expect(Number(meals[0].kcal)).toBeCloseTo((Number(food.kcal_100g) * 150) / 100, 0);
      expect((await fetchDashboard(a.client, a.id)).todayNutrition.entries).toBe(1);

      const forged = await a.client.from("meal_logs").insert({ user_id: a.id, day: today, meal_type: "lunch", food_id: eggId, grams: 100, kcal: 1 });
      expect(forged.error).not.toBeNull();
      const unknown = await a.client.from("meal_logs").insert({ user_id: a.id, day: today, meal_type: "lunch", food_id: 999999999, grams: 100 });
      expect(unknown.error).not.toBeNull();
      const edit = await a.client.from("meal_logs").update({ kcal: 1 }).eq("id", mealId);
      expect(edit.error).not.toBeNull();
    });

    it("another user cannot see or change my meals", async () => {
      expect(await fetchMeals(b.client, b.id, today)).toHaveLength(0);
      expect((await b.client.from("meal_logs").select("*").eq("id", mealId)).data).toEqual([]);
      expect((await b.client.from("meal_logs").delete().eq("id", mealId).select()).data ?? []).toEqual([]);
      expect((await b.client.from("meal_logs").insert({ user_id: a.id, day: today, meal_type: "lunch", food_id: eggId, grams: 100 })).error).not.toBeNull();
    });

    it("weight and measurements: upsert per day, private", async () => {
      await logWeight(a.client, today, 80.5);
      await logWeight(a.client, today, 79.9);
      const w = await fetchWeightLogs(a.client, a.id, today);
      expect(w).toHaveLength(1);
      expect(Number(w[0].weight_kg)).toBe(79.9);
      expect((await fetchDashboard(a.client, a.id)).latestWeight?.weight_kg).toBe(79.9);
      expect(await fetchWeightLogs(b.client, b.id, today)).toHaveLength(0);
      await expect(logWeight(a.client, today, 5)).rejects.toThrow();
      await logMeasurements(a.client, today, { waist: 82.5, chest: 100 });
      await expect(logMeasurements(a.client, today, {})).rejects.toThrow();
      expect((await a.client.from("weight_logs").insert({ user_id: a.id, day: today, weight_kg: 70 })).error).not.toBeNull();
    });

    it("workouts award XP through the RPC; deleting one removes its XP; others cannot delete it", async () => {
      const before = (await fetchDashboard(a.client, a.id)).totalXp;
      const r = await logWorkout(a.client, { kind: "strength", title: "Push day", duration_min: 45 });
      expect(r.xp_awarded).toBe(20);
      expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(before + 20);
      expect((await fetchWorkouts(a.client, a.id, today))[0].title).toBe("Push day");
      expect((await a.client.from("workouts").insert({ user_id: a.id, day: today, kind: "cardio", title: "x", duration_min: 30 })).error).not.toBeNull();
      expect((await b.client.from("workouts").delete().eq("id", r.workout_id).select()).data ?? []).toEqual([]);
      await deleteWorkout(a.client, r.workout_id);
      expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(before);
    });

    it("meal photos: private upload, signed URL works for me, not for others", async () => {
      await uploadMealPhoto(a.client, a.id, { day: today, data: PNG, contentType: "image/png", mealType: "lunch" });
      const photos = await fetchMealPhotos(a.client, a.id, today);
      expect(photos).toHaveLength(1);
      expect(photos[0].storage_path.startsWith(`${a.id}/meals/`)).toBe(true);
      expect(photos[0].url).toBeTruthy();
      expect((await fetch(photos[0].url!)).ok).toBe(true); // short-lived signed URL works

      expect((await b.client.storage.from("private-photos").createSignedUrl(photos[0].storage_path, 60)).error).not.toBeNull();
      expect(await fetchMealPhotos(b.client, b.id, today)).toHaveLength(0);
      // B cannot create a row pointing into A's folder, nor upload there.
      const row = await b.client.from("meal_photos").insert({ user_id: b.id, day: today, storage_path: photos[0].storage_path });
      expect(row.error).not.toBeNull();
      const up = await b.client.storage.from("private-photos").upload(`${a.id}/meals/evil.png`, PNG, { contentType: "image/png" });
      expect(up.error).not.toBeNull();

      await deleteMealPhoto(a.client, photos[0]);
      expect(await fetchMealPhotos(a.client, a.id, today)).toHaveLength(0);
    });
  });
  // ---------------------------------------------------------------- Phase 4 (migration 0005): BODY VISION / BODY LEVEL
  // A real unlock needs a weigh-in recorded 3+ days before its confirmation, so this suite can only check the
  // negatives and the storage behaviour. The unlock logic itself is covered by the local database tests.
  describe("Phase 4: BODY VISION", () => {
    let today: string;

    it("rules are readable; a weight-loss goal needs an adult profile; the server picks the start weight", async () => {
      today = await fetchToday(a.client, a.id);
      expect((await fetchBodyRules(a.client)).confirm_days).toBe(3);
      // B has not logged any weight, so cannot set a goal.
      await expect(setBodyGoal(b.client, 70, 1)).rejects.toThrow(/Log your weight today/);
      // A has weighed in (Phase 3), but a loss goal needs height and birth year first.
      await expect(setBodyGoal(a.client, 70, 1)).rejects.toThrow(/height and birth year|Weight-loss/);
      await saveBodyProfile(a.client, a.id, { height_cm: 175, sex: "male", birth_year: Number(today.slice(0, 4)) - 30, activity_level: "moderate" });
      await setBodyGoal(a.client, 76.9, 1);
      const goal = await fetchActiveBodyGoal(a.client, a.id);
      expect(goal).not.toBeNull();
      expect(Number(goal!.start_weight_kg)).toBe(79.9); // the latest real weigh-in, never client supplied
      expect(goal!.unlocked).toBe(0);
    });

    it("rejects implausible weights and below-healthy-BMI targets", async () => {
      // Compared with the neighbouring weigh-in (today's), a jump to 150 kg the day before is a typo.
      await expect(logWeight(a.client, addDays(today, -1), 150)).rejects.toThrow(/Please check the number/);
      await expect(setBodyGoal(a.client, 50, 1)).rejects.toThrow(/BMI below 18\.5/);
    });

    it("cannot be unlocked in one sitting: photo + weigh-in + re-weigh now earns nothing", async () => {
      await uploadBodyPhoto(a.client, a.id, { day: today, pose: "front", data: PNG, contentType: "image/png" });
      await logWeight(a.client, today, 79.7);
      const statuses = await fetchWeighInStatus(a.client);
      expect(statuses.length).toBeGreaterThan(0);
      expect(statuses.every((st) => st.status !== "verified")).toBe(true);
      const goal = await fetchActiveBodyGoal(a.client, a.id);
      expect(await fetchMilestones(a.client, goal!.id)).toHaveLength(0);
    });

    it("clients cannot write goals, milestones or call the unlocker", async () => {
      const goal = await fetchActiveBodyGoal(a.client, a.id);
      expect((await a.client.from("body_goals").insert({ user_id: a.id, start_weight_kg: 120, target_weight_kg: 60, step_kg: 1, start_day: today })).error).not.toBeNull();
      expect((await a.client.from("body_goals").update({ target_weight_kg: 79 }).eq("id", goal!.id)).error).not.toBeNull();
      expect((await a.client.from("body_milestones").insert({ goal_id: goal!.id, user_id: a.id, k: 1, weight_kg: 79 })).error).not.toBeNull();
      expect((await a.client.rpc("refresh_body_milestones", { p_user: a.id })).error).not.toBeNull();
    });

    it("body photos: private, signed URL works for me only, paths tied to my folder", async () => {
      const { photos, total } = await fetchBodyPhotos(a.client, a.id, { limit: 24 });
      expect(total).toBe(1);
      expect(photos[0].storage_path.startsWith(`${a.id}/body/`)).toBe(true);
      expect((await fetch(photos[0].url!)).ok).toBe(true);

      expect((await fetchBodyPhotos(b.client, b.id, {})).total).toBe(0);
      expect(await fetchActiveBodyGoal(b.client, b.id)).toBeNull();
      expect(await fetchWeighInStatus(b.client)).toHaveLength(0);
      expect((await b.client.storage.from("private-photos").createSignedUrl(photos[0].storage_path, 60)).error).not.toBeNull();
      expect((await b.client.from("body_photos").insert({ user_id: b.id, day: today, pose: "front", storage_path: photos[0].storage_path })).error).not.toBeNull();
      expect((await b.client.storage.from("private-photos").upload(`${a.id}/body/evil.png`, PNG, { contentType: "image/png" })).error).not.toBeNull();

      await deleteBodyPhoto(a.client, photos[0]);
      expect((await fetchBodyPhotos(a.client, a.id, {})).total).toBe(0);
      await archiveBodyGoal(a.client);
      expect(await fetchActiveBodyGoal(a.client, a.id)).toBeNull();
    });
  });
  // ---------------------------------------------------------------- Phase 5 (migration 0006)
  // A real focus completion needs a real 24+ minute wait, so this checks the negatives and the privacy/isolation rules.
  describe("Phase 5: academics, lifestyle, mind, self-care", () => {
    let today: string;

    it("focus sessions: early completion is rejected, only one can be active, abandoning frees you", async () => {
      today = await fetchToday(a.client, a.id);
      const xpBefore = (await fetchDashboard(a.client, a.id)).totalXp;
      const s1 = await startFocus(a.client, 25, null, null);
      expect((await fetchActiveFocus(a.client, a.id))?.id).toBe(s1.id);
      await expect(completeFocus(a.client, s1.id)).rejects.toThrow(/too early/);
      await expect(startFocus(a.client, 25, null, null)).rejects.toThrow(/already have/);
      await expect(completeFocus(b.client, s1.id)).rejects.toThrow(/not found/);
      await expect(abandonFocus(b.client, s1.id)).rejects.toThrow(/not found/);
      await abandonFocus(a.client, s1.id);
      expect(await fetchActiveFocus(a.client, a.id)).toBeNull();
      expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(xpBefore); // nothing was awarded
      expect(await fetchFocusMinutes(a.client, 14)).toEqual([]);
    });

    it("clients cannot write sessions or XP directly; one user cannot reference another's subject or task", async () => {
      expect((await a.client.from("focus_sessions").insert({ user_id: a.id, planned_minutes: 25 })).error).not.toBeNull();
      await createSubject(a.client, a.id, "Maths");
      const subject = (await fetchSubjects(a.client, a.id))[0];
      await createTask(a.client, a.id, { title: "Chapter 1", subject_id: subject.id });
      // B points a task and a session at A's subject: the composite foreign keys must refuse.
      await expect(createTask(b.client, b.id, { title: "sneaky", subject_id: subject.id })).rejects.toThrow();
      await expect(startFocus(b.client, 25, subject.id, null)).rejects.toThrow();
      expect(await fetchActiveFocus(b.client, b.id)).toBeNull();
    });

    it("journal: private to its owner, and search treats % and _ literally", async () => {
      await createJournal(a.client, a.id, { day: today, body: "100% done with the first draft" });
      await createJournal(a.client, a.id, { day: today, body: "an ordinary entry" });
      expect((await fetchJournal(b.client, b.id, {})).total).toBe(0);
      expect((await b.client.from("journal_entries").select("*")).data).toEqual([]);
      const literal = await fetchJournal(a.client, a.id, { search: "%" });
      expect(literal.rows.map((r) => r.body)).toEqual(["100% done with the first draft"]);
      expect((await fetchJournal(a.client, a.id, { search: "zzz-no-match" })).total).toBe(0);
    });

    it("DSA tracker: summary counts come from the database; unsafe links are rejected", async () => {
      const base = { platform: "leetcode" as const, difficulty: "easy" as const, topic: "arrays", status: "solved" as const, day: today };
      await createDsa(a.client, a.id, { ...base, title: "Two Sum", url: "https://leetcode.com/problems/two-sum" });
      await expect(createDsa(a.client, a.id, { ...base, title: "Bad link", url: "javascript:alert(1)" })).rejects.toThrow();
      const rows = await fetchDsaSummary(a.client);
      expect(rows.reduce((n, r) => n + Number(r.n), 0)).toBe(1);
      expect(await fetchDsaSummary(b.client)).toEqual([]);
    });

    it("placement: the suggested checklist can be added twice without duplicates", async () => {
      await addPlacementTasks(a.client, a.id, [...PLACEMENT_SUGGESTIONS]);
      await addPlacementTasks(a.client, a.id, [...PLACEMENT_SUGGESTIONS]);
      expect(await fetchPlacementTasks(a.client, a.id)).toHaveLength(PLACEMENT_SUGGESTIONS.length);
      expect(await fetchPlacementTasks(b.client, b.id)).toHaveLength(0);
    });

    it("sleep and water: bounded, server-validated, and aggregates are available over the API", async () => {
      const wake = new Date(Date.now() - 2 * 3_600_000);
      await logSleep(a.client, new Date(wake.getTime() - 8 * 3_600_000).toISOString(), wake.toISOString(), 4);
      await expect(logSleep(a.client, new Date().toISOString(), new Date(Date.now() + 9 * 3_600_000).toISOString(), null)).rejects.toThrow(/future/);
      expect((await a.client.from("sleep_logs").insert({ user_id: a.id, day: today, slept_at: new Date().toISOString(), woke_at: new Date().toISOString() })).error).not.toBeNull();
      await addWater(a.client, a.id, today, 250);
      await expect(addWater(a.client, a.id, addDays(today, 5), 250)).rejects.toThrow();
      expect((await fetchWaterDay(a.client, a.id, today)).reduce((n, w) => n + w.ml, 0)).toBe(250);
      expect((await fetchWaterByDay(a.client, 7)).length).toBeGreaterThan(0);
      expect(await fetchMoodByDay(a.client, 14)).toEqual([]);
    });

    it("self-care: logs are per item and day, and cannot be written against another user's item", async () => {
      await createCareItem(a.client, a.id, { category: "skincare", title: "Cleanser", every_days: 1, time_of_day: "pm" });
      const item = (await a.client.from("care_items").select("id").eq("user_id", a.id).single()).data!;
      await setCareDone(a.client, a.id, item.id, today, true);
      await expect(setCareDone(a.client, a.id, item.id, today, true)).rejects.toThrow();
      await expect(setCareDone(b.client, b.id, item.id, today, true)).rejects.toThrow();
      expect((await fetchCareLastDone(a.client)).get(item.id)).toBe(today);
      expect((await fetchCareLastDone(b.client)).size).toBe(0);
    });
  });
  // ---------------------------------------------------------------- Phase 6 (migration 0007): steps sync
  // The Health Connect side itself needs a development build on a device; this checks what the server enforces.
  describe("Phase 6: steps from Health Connect", () => {
    it("a synced day replaces a typed one and can no longer be typed over; other days stay editable", async () => {
      const day = await fetchToday(a.client, a.id);
      const yesterday = addDays(day, -1);
      await logTodaySteps(a.client, 1200, yesterday);
      expect(await syncHealthSteps(a.client, [day], [7000])).toBe(1);
      const rows = (await a.client.from("daily_steps").select("day, steps, source").in("day", [day, yesterday])).data!;
      expect(rows.find((r) => r.day === day)).toMatchObject({ steps: 7000, source: "health_connect" });
      expect(rows.find((r) => r.day === yesterday)).toMatchObject({ steps: 1200, source: "manual" }); // not touched by the sync
      await expect(logTodaySteps(a.client, 5, day)).rejects.toThrow(/Health Connect/);
      await logTodaySteps(a.client, 1300, yesterday); // still editable
      expect((await fetchDashboard(a.client, a.id)).todayStepsSource).toBe("health_connect");
    });

    it("rejects bad batches and cannot be used to write another user's steps or XP", async () => {
      const day = await fetchToday(a.client, a.id);
      await expect(syncHealthSteps(a.client, [addDays(day, 1)], [100])).rejects.toThrow(/last 30 days/);
      await expect(syncHealthSteps(a.client, [addDays(day, -31)], [100])).rejects.toThrow(/last 30 days/);
      await expect(syncHealthSteps(a.client, [day, day], [1, 2])).rejects.toThrow(/only once/);
      await expect(syncHealthSteps(a.client, [day], [200001])).rejects.toThrow(/between 0 and 200000/);
      expect((await a.client.from("daily_steps").update({ steps: 1 }).eq("user_id", a.id)).error).not.toBeNull();
      expect((await a.client.from("daily_steps").delete().eq("user_id", a.id)).error).not.toBeNull();
      const bDay = await fetchToday(b.client, b.id);
      await syncHealthSteps(b.client, [bDay], [100]);
      expect((await a.client.from("daily_steps").select("steps").eq("user_id", b.id)).data).toEqual([]);
      expect((await a.client.from("profiles").update({ health_synced_at: null }).eq("id", a.id)).error).not.toBeNull();
    });
  });
  // ---------------------------------------------------------------- Phase 7 (migration 0008)
  describe("Phase 7: achievements, challenges, analytics, settings", () => {
    let today: string;

    it("challenges: current week, nothing claimable without XP-earning activity, no forging", async () => {
      today = await fetchToday(a.client, a.id);
      const list = await fetchChallenges(a.client);
      expect(list.map((c) => c.key)).toEqual(["week_habits", "week_workouts", "week_focus"]);
      expect(new Date(list[0].week_start + "T00:00:00Z").getUTCDay()).toBe(1); // Monday
      await expect(claimChallenge(a.client, "week_focus")).rejects.toThrow(/not complete/);
      await expect(claimChallenge(a.client, "does_not_exist")).rejects.toThrow(/not found/);
      expect((await a.client.from("challenge_claims").insert({ user_id: a.id, challenge_key: "week_focus", week_start: today })).error).not.toBeNull();
      expect((await a.client.from("xp_events").insert({ user_id: a.id, amount: 30, source: "challenge" })).error).not.toBeNull();
    });

    it("achievements: badges unlock server-side, idempotently, and award no XP; clients cannot write them", async () => {
      const xpBefore = (await fetchDashboard(a.client, a.id)).totalXp;
      const first = await refreshAchievements(a.client);
      expect(first).toContain("first_goal"); // an earlier test completed a goal (the habit one was undone)
      expect(await refreshAchievements(a.client)).toEqual([]);
      const all = await fetchAchievements(a.client);
      expect(all.find((x) => x.key === "first_goal")!.unlocked_at).not.toBeNull();
      expect(all.find((x) => x.key === "streak_30")!.unlocked_at).toBeNull();
      expect((await fetchDashboard(a.client, a.id)).totalXp).toBe(xpBefore);
      expect((await a.client.from("user_achievements").insert({ user_id: a.id, key: "streak_30" })).error).not.toBeNull();
      expect((await b.client.from("user_achievements").select("*").eq("user_id", a.id)).data).toEqual([]);
    });

    it("daily activity: the requested number of days, ending today, private to the user", async () => {
      const rows = await fetchDailyActivity(a.client, 14);
      expect(rows).toHaveLength(14);
      expect(rows[13].day).toBe(today);
      expect(rows.some((r) => r.habits_done > 0 || r.water_ml > 0)).toBe(true);
      expect((await fetchDailyActivity(b.client, 14)).every((r) => r.habits_done === 0 && r.workouts === 0)).toBe(true);
      expect(await fetchDailyActivity(a.client, 100000)).toHaveLength(180);
    });

    it("settings: the display name can be changed, and nothing else on the profile can be forged", async () => {
      await updateDisplayName(a.client, a.id, "Alice Renamed");
      expect((await fetchDashboard(a.client, a.id)).profile?.display_name).toBe("Alice Renamed");
      await expect(updateDisplayName(a.client, a.id, "")).rejects.toThrow();
      expect((await a.client.from("profiles").update({ created_at: new Date().toISOString() }).eq("id", a.id)).error).not.toBeNull();
    });

    it("account deletion: removes EVERY stored file (even outside meals/ and body/), and the user can no longer sign in", async () => {
      const c = await makeUser("c", "Carol Temp");
      const cToday = await fetchToday(c.client, c.id);
      const bucket = c.client.storage.from("private-photos");
      await uploadMealPhoto(c.client, c.id, { day: cToday, data: PNG, contentType: "image/png" });
      await uploadBodyPhotoForDelete(c.client, c.id, { day: cToday, pose: "front", data: PNG, contentType: "image/png" });
      expect((await bucket.upload(`${c.id}/loose.png`, PNG, { contentType: "image/png" })).error).toBeNull(); // root level
      expect((await bucket.upload(`${c.id}/other/nested.png`, PNG, { contentType: "image/png" })).error).toBeNull(); // unplanned folder

      // Wrong confirmation is refused and changes nothing.
      expect((await c.client.rpc("delete_my_account", { p_confirm: "nope" })).error).not.toBeNull();
      expect((await c.client.from("profiles").select("id").eq("id", c.id)).data).toHaveLength(1);

      // File cleanup must remove all four files. Check with Carol's OWN client: another user could never see her files either way.
      expect(await deleteAllPhotoFiles(c.client, c.id)).toBe(4);
      const root = await bucket.list(c.id);
      expect(root.error).toBeNull();
      expect(root.data ?? []).toEqual([]);

      await deleteMyAccount(c.client, c.id);
      const again = await newClient().auth.signInWithPassword({ email: c.email, password: c.password });
      expect(again.error).not.toBeNull(); // the account is really gone
    }, 60_000);
  });
});
