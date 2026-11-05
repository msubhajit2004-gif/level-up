import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPORT_TABLES } from "@levelup/shared";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const BASE = [
  "0001_init.sql",
  "0002_security_hardening.sql",
  "0003_habits_goals_xp.sql",
  "0004_fitness_nutrition.sql",
  "0005_body_vision.sql",
  "0006_academics_lifestyle.sql",
  "0007_health_steps.sql",
];
const MIGRATIONS = process.env.PHASE7_MIGRATIONS ? process.env.PHASE7_MIGRATIONS.split(",") : [...BASE, "0008_gamification_analytics.sql"];

describe("Phase 7: achievements, weekly challenges, analytics, account deletion", () => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const anon: Actor = { kind: "anon" };

  beforeAll(async () => {
    db = await createDb(MIGRATIONS);
  }, 60_000);
  afterAll(() => db.close());

  type U = { id: string; actor: Actor };
  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  const rpc = async <T = Record<string, unknown>>(actor: Actor, fn: string, ...args: unknown[]) => {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    return (await q<{ r: T }>(actor, `select public.${fn}(${ph}) as r`, args)).rows[0].r;
  };
  async function newUser(): Promise<U> {
    const id = await signUp(db, `p7u${n++}@example.com`, { display_name: "T" });
    return { id, actor: { kind: "user", id } };
  }
  const totalXp = async (u: U) => Number((await q<{ r: string }>(u.actor, "select public.get_total_xp() r")).rows[0].r);
  const weekStart = async () =>
    (await q<{ d: string }>(admin, "select to_char(date_trunc('week', now() at time zone 'UTC')::date, 'YYYY-MM-DD') d")).rows[0].d;
  const dayOf = async (offset = 0) =>
    (await q<{ d: string }>(admin, "select to_char((now() at time zone 'UTC')::date + $1::int, 'YYYY-MM-DD') d", [offset])).rows[0].d;
  const weekDay = async (i: number) =>
    (await q<{ d: string }>(admin, "select to_char(date_trunc('week', now() at time zone 'UTC')::date + $1::int, 'YYYY-MM-DD') d", [i])).rows[0].d;

  // ---- seeding: rows shaped exactly like the real award paths produce (activity row + linked xp_events row)
  const mkHabit = async (u: U) =>
    (await q<{ id: string }>(u.actor, "insert into habits (user_id, title) values ($1, 'h') returning id", [u.id])).rows[0].id;
  async function seedHabitDay(u: U, habit: string, day: string, withXp: boolean) {
    const hc = (await q<{ id: string }>(admin, "insert into habit_completions (habit_id, user_id, day) values ($1, $2, $3) returning id", [habit, u.id, day])).rows[0].id;
    if (withXp) await q(admin, "insert into xp_events (user_id, amount, source, habit_completion_id) values ($1, 10, 'habit', $2)", [u.id, hc]);
  }
  async function seedWorkout(u: U, day: string, withXp: boolean) {
    const w = (await q<{ id: string }>(admin, "insert into workouts (user_id, day, kind, title, duration_min) values ($1, $2, 'cardio', 'Run', 30) returning id", [u.id, day])).rows[0].id;
    if (withXp) await q(admin, "insert into xp_events (user_id, amount, source, workout_id) values ($1, 20, 'workout', $2)", [u.id, w]);
  }
  async function seedFocus(u: U, minutes: number, withXp: boolean) {
    const s = (await q<{ id: string }>(admin,
      "insert into focus_sessions (user_id, planned_minutes, started_at, completed_at, credited_minutes) values ($1, $2, now() - interval '3 hours', now() - interval '2 hours', $2) returning id",
      [u.id, minutes])).rows[0].id;
    if (withXp) await q(admin, "insert into xp_events (user_id, amount, source, focus_session_id) values ($1, 10, 'study', $2)", [u.id, s]);
  }
  const progress = async (u: U, key: string) =>
    (await q<{ key: string; progress: number }>(u.actor, "select key, progress from public.get_challenges()")).rows.find((r) => r.key === key)!.progress;
  const challengeXp = async (u: U) =>
    Number((await q<{ s: string }>(admin, "select coalesce(sum(amount), 0)::text s from xp_events where user_id = $1 and source = 'challenge'", [u.id])).rows[0].s);

  describe("weekly challenges", () => {
    it("lists the current local week, Monday to Sunday, with zero progress for a new user", async () => {
      const u = await newUser();
      const rows = (await q<{ key: string; progress: number; claimed: boolean; xp: number; ws: string; we: string }>(
        u.actor, "select key, progress, claimed, xp, to_char(week_start, 'YYYY-MM-DD') ws, to_char(week_end, 'YYYY-MM-DD') we from public.get_challenges()")).rows;
      expect(rows.map((r) => r.key)).toEqual(["week_habits", "week_workouts", "week_focus"]);
      expect(rows.every((r) => r.progress === 0 && !r.claimed && r.xp === 30)).toBe(true);
      expect(rows[0].ws).toBe(await weekStart());
      const dow = (await q<{ d: number }>(admin, "select extract(isodow from $1::date)::int d", [rows[0].ws])).rows[0].d;
      expect(dow).toBe(1); // Monday
      expect(rows[0].we).toBe(await weekDay(6));
    });

    it("counts only activity that earned XP: completions without XP do not move progress", async () => {
      const u = await newUser();
      const habit = await mkHabit(u);
      for (let i = 0; i < 5; i++) await seedHabitDay(u, habit, await weekDay(i), false);
      expect(await progress(u, "week_habits")).toBe(0);
      await expect(rpc(u.actor, "claim_challenge", "week_habits")).rejects.toThrow(/not complete/);
      const habit2 = await mkHabit(u);
      for (let i = 0; i < 5; i++) await seedHabitDay(u, habit2, await weekDay(i), true);
      expect(await progress(u, "week_habits")).toBe(5);
    });

    it("claiming awards XP once; a second claim and an early claim earn nothing", async () => {
      const u = await newUser();
      await expect(rpc(u.actor, "claim_challenge", "week_habits")).rejects.toThrow(/not complete/);
      const habit = await mkHabit(u);
      for (let i = 0; i < 5; i++) await seedHabitDay(u, habit, await weekDay(i), true);
      const before = await totalXp(u);
      expect(await rpc(u.actor, "claim_challenge", "week_habits")).toMatchObject({ already_claimed: false, xp_awarded: 30 });
      expect(await rpc(u.actor, "claim_challenge", "week_habits")).toMatchObject({ already_claimed: true, xp_awarded: 0 });
      expect(await totalXp(u)).toBe(before + 30);
      const row = (await q<{ claimed: boolean }>(u.actor, "select claimed from public.get_challenges() where key = 'week_habits'")).rows[0];
      expect(row.claimed).toBe(true);
    });

    it("workout and focus challenges follow the XP-earning rows, so the XP caps still bind", async () => {
      const u = await newUser();
      // Five real workout logs in one day: the cap (40 XP per 24h) means only two earn XP.
      for (let i = 0; i < 5; i++) await rpc(u.actor, "log_workout", "cardio", `w${i}`, 30);
      expect(await progress(u, "week_workouts")).toBe(2);
      await expect(rpc(u.actor, "claim_challenge", "week_workouts")).rejects.toThrow(/not complete/);

      const v = await newUser();
      for (let i = 0; i < 3; i++) await seedWorkout(v, await weekDay(i), true);
      await seedWorkout(v, await weekDay(3), false);
      expect(await progress(v, "week_workouts")).toBe(3);
      expect(await rpc(v.actor, "claim_challenge", "week_workouts")).toMatchObject({ xp_awarded: 30 });

      const f = await newUser();
      for (let i = 0; i < 3; i++) await seedFocus(f, 50, true);
      await seedFocus(f, 90, false); // finished too late to earn XP: does not count
      expect(await progress(f, "week_focus")).toBe(150);
      expect(await rpc(f.actor, "claim_challenge", "week_focus")).toMatchObject({ xp_awarded: 30 });
    });

    it("the most a user can earn from challenges in a week is 90 XP", async () => {
      const u = await newUser();
      const habit = await mkHabit(u);
      for (let i = 0; i < 5; i++) await seedHabitDay(u, habit, await weekDay(i), true);
      for (let i = 0; i < 3; i++) await seedWorkout(u, await weekDay(i), true);
      for (let i = 0; i < 3; i++) await seedFocus(u, 50, true);
      for (const key of ["week_habits", "week_workouts", "week_focus"]) await rpc(u.actor, "claim_challenge", key);
      expect(await challengeXp(u)).toBe(90);
      for (const key of ["week_habits", "week_workouts", "week_focus"]) {
        expect(await rpc(u.actor, "claim_challenge", key)).toMatchObject({ already_claimed: true, xp_awarded: 0 });
      }
      expect(await challengeXp(u)).toBe(90);
    });

    it("is per user, validates the key, and cannot be forged", async () => {
      const a = await newUser();
      const b = await newUser();
      const habit = await mkHabit(a);
      for (let i = 0; i < 5; i++) await seedHabitDay(a, habit, await weekDay(i), true);
      await rpc(a.actor, "claim_challenge", "week_habits");
      expect(await progress(b, "week_habits")).toBe(0);
      await expect(rpc(b.actor, "claim_challenge", "week_habits")).rejects.toThrow(/not complete/);
      await expect(rpc(a.actor, "claim_challenge", "nope")).rejects.toThrow(/not found/);
      await expect(q(a.actor, "insert into challenge_claims (user_id, challenge_key, week_start) values ($1, 'week_focus', current_date)", [a.id])).rejects.toThrow(DENIED);
      await expect(q(a.actor, "update challenges set target = 1")).rejects.toThrow(DENIED);
      await expect(q(a.actor, "insert into xp_events (user_id, amount, source) values ($1, 30, 'challenge')", [a.id])).rejects.toThrow(DENIED);
      await expect(rpc(anon, "claim_challenge", "week_habits")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "get_challenges")).rejects.toThrow(DENIED);
      expect((await q(b.actor, "select * from challenge_claims")).rows).toHaveLength(0);
    });

    it("the week follows the user's own timezone", async () => {
      const u = await newUser();
      await rpc(u.actor, "set_timezone", "Pacific/Kiritimati");
      const got = (await q<{ ws: string }>(u.actor, "select to_char(week_start, 'YYYY-MM-DD') ws from public.get_challenges() limit 1")).rows[0].ws;
      const want = (await q<{ d: string }>(admin, "select to_char(date_trunc('week', now() at time zone 'Pacific/Kiritimati')::date, 'YYYY-MM-DD') d")).rows[0].d;
      expect(got).toBe(want);
    });

    it("focus minutes are bucketed by the user's LOCAL day, deterministically", async () => {
      const u = await newUser();
      await rpc(u.actor, "set_timezone", "Pacific/Kiritimati"); // UTC+14
      // 00:30 on the local Monday of this week: that instant is the previous day in UTC, but it is inside the local week.
      const mondayLocal = "(date_trunc('week', now() at time zone 'Pacific/Kiritimati') + interval '30 minutes') at time zone 'Pacific/Kiritimati'";
      const sid = (await q<{ id: string }>(admin,
        `insert into focus_sessions (user_id, planned_minutes, started_at, completed_at, credited_minutes)
         values ($1, 50, ${mondayLocal} - interval '50 minutes', ${mondayLocal}, 50) returning id`, [u.id])).rows[0].id;
      await q(admin, "insert into xp_events (user_id, amount, source, focus_session_id) values ($1, 10, 'study', $2)", [u.id, sid]);
      expect(await progress(u, "week_focus")).toBe(50);
    });

    it("award_xp is still not callable and exists in exactly one signature", async () => {
      const u = await newUser();
      await expect(rpc(u.actor, "award_xp", u.id, "challenge")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "award_xp", u.id, "challenge")).rejects.toThrow(DENIED);
      const sigs = await q(admin, "select pg_get_function_identity_arguments(oid) from pg_proc where proname = 'award_xp' and pronamespace = 'public'::regnamespace");
      expect(sigs.rows).toHaveLength(1);
    });

    it("earlier XP sources still work after award_xp was replaced again", async () => {
      const u = await newUser();
      const h = await mkHabit(u);
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ xp_awarded: 10 });
      expect(await rpc(u.actor, "log_workout", "strength", "Legs", 40)).toMatchObject({ xp_awarded: 20 });
      const s = (await rpc<{ id: string }>(u.actor, "start_focus_session", 25)).id;
      await q(admin, "update focus_sessions set started_at = now() - interval '26 minutes' where id = $1", [s]);
      expect(await rpc(u.actor, "complete_focus_session", s)).toMatchObject({ xp_awarded: 10 });
      expect(await totalXp(u)).toBe(40);
    });
  });

  describe("achievements (badges only)", () => {
    const get = async (u: U) =>
      (await q<{ key: string; value: string; threshold: number; unlocked_at: string | null }>(u.actor, "select key, value::text, threshold, unlocked_at from public.get_achievements()")).rows;

    it("starts with everything locked and progress at zero", async () => {
      const u = await newUser();
      const rows = await get(u);
      expect(rows.length).toBeGreaterThanOrEqual(20);
      expect(rows.every((r) => Number(r.value) === 0 && r.unlocked_at === null)).toBe(true);
      expect(await rpc(u.actor, "refresh_achievements")).toEqual([]);
    });

    it("unlocks what has been earned, returns only NEW unlocks, and is idempotent", async () => {
      const u = await newUser();
      const h = await mkHabit(u);
      await rpc(u.actor, "complete_habit", h);
      await rpc(u.actor, "log_workout", "cardio", "Run", 30);
      const first = await rpc<string[]>(u.actor, "refresh_achievements");
      expect(first.sort()).toEqual(["first_habit", "first_workout"]);
      expect(await rpc(u.actor, "refresh_achievements")).toEqual([]);
      const rows = await get(u);
      expect(rows.find((r) => r.key === "first_habit")!.unlocked_at).not.toBeNull();
      expect(rows.find((r) => r.key === "habits_100")).toMatchObject({ value: "1", unlocked_at: null });
    });

    it("measures the longest streak of any single habit", async () => {
      const u = await newUser();
      const a = await mkHabit(u);
      const b = await mkHabit(u);
      for (let i = 0; i < 7; i++) await seedHabitDay(u, a, await dayOf(-i), false); // 7 in a row
      for (const i of [10, 11, 12, 14, 15]) await seedHabitDay(u, b, await dayOf(-i), false); // 3 then 2
      const rows = await get(u);
      expect(Number(rows.find((r) => r.key === "streak_7")!.value)).toBe(7);
      expect((await rpc<string[]>(u.actor, "refresh_achievements")).includes("streak_7")).toBe(true);
      expect(rows.find((r) => r.key === "streak_30")!.unlocked_at).toBeNull();
    });

    it("never awards XP, and an unlock survives deleting the data that earned it", async () => {
      const u = await newUser();
      const h = await mkHabit(u);
      for (let i = 0; i < 7; i++) await seedHabitDay(u, h, await dayOf(-i), false);
      const before = await totalXp(u);
      await rpc(u.actor, "refresh_achievements");
      expect(await totalXp(u)).toBe(before);
      await q(admin, "delete from habit_completions where user_id = $1", [u.id]);
      expect((await get(u)).find((r) => r.key === "first_habit")!.unlocked_at).not.toBeNull();
    });

    it("is private, server-written only, and unavailable to anon", async () => {
      const a = await newUser();
      const b = await newUser();
      await rpc(a.actor, "complete_habit", await mkHabit(a));
      await rpc(a.actor, "refresh_achievements");
      expect((await q(b.actor, "select * from user_achievements")).rows).toHaveLength(0);
      expect((await get(b)).every((r) => r.unlocked_at === null)).toBe(true);
      await expect(q(b.actor, "insert into user_achievements (user_id, key) values ($1, 'streak_30')", [b.id])).rejects.toThrow(DENIED);
      await expect(q(b.actor, "update achievements set threshold = 1")).rejects.toThrow(DENIED);
      await expect(rpc(b.actor, "achievement_metrics", b.id)).rejects.toThrow(DENIED);
      await expect(rpc(anon, "refresh_achievements")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "get_achievements")).rejects.toThrow(DENIED);
    });
  });

  describe("analytics: per-day activity", () => {
    const rows = async (u: U, days?: number) =>
      (await q<{ day: string; habits_done: number; workouts: number; focus_minutes: number; meals_kcal: string; water_ml: number; sleep_min: number; mood_avg: string | null; steps: number | null; xp: number }>(
        u.actor, "select to_char(day, 'YYYY-MM-DD') as day, habits_done, workouts, focus_minutes, meals_kcal::text, water_ml, sleep_min, mood_avg::text, steps, xp from public.get_daily_activity($1)", [days ?? 30])).rows;

    it("returns exactly the requested days, oldest first, ending today, with zeros (and nulls for unlogged mood and steps)", async () => {
      const u = await newUser();
      const r = await rows(u, 7);
      expect(r).toHaveLength(7);
      expect(r[6].day).toBe(await dayOf());
      expect(r[0].day).toBe(await dayOf(-6));
      expect(r.every((d) => d.habits_done === 0 && d.workouts === 0 && d.focus_minutes === 0 && d.water_ml === 0 && d.xp === 0)).toBe(true);
      expect(r.every((d) => d.mood_avg === null && d.steps === null)).toBe(true);
    });

    it("sums each source on the right local day", async () => {
      const u = await newUser();
      const today = await dayOf();
      const yesterday = await dayOf(-1);
      const h = await mkHabit(u);
      await seedHabitDay(u, h, today, true);
      await q(u.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250), ($1, $2, 500), ($1, $3, 300)", [u.id, today, yesterday]);
      await q(u.actor, "insert into mood_logs (user_id, day, mood) values ($1, $2, 2), ($1, $2, 4)", [u.id, today]);
      await q(u.actor, "select public.log_steps_manual($1::date, 4321)", [yesterday]);
      await seedFocus(u, 25, true);
      const r = await rows(u, 3);
      const t = r.find((d) => d.day === today)!;
      const y = r.find((d) => d.day === yesterday)!;
      expect(t).toMatchObject({ habits_done: 1, water_ml: 750, xp: 20, focus_minutes: 25 });
      expect(Number(t.mood_avg)).toBe(3);
      expect(y).toMatchObject({ water_ml: 300, steps: 4321 });
    });

    it("buckets XP by the user's local day, not UTC", async () => {
      const u = await newUser();
      await rpc(u.actor, "set_timezone", "Pacific/Kiritimati"); // UTC+14
      // 00:30 on the local date: in UTC that instant falls on the PREVIOUS date, so the two bucketings disagree.
      await q(admin,
        "insert into xp_events (user_id, amount, source, created_at) values ($1, 7, 'seed', (date_trunc('day', now() at time zone 'Pacific/Kiritimati') + interval '30 minutes') at time zone 'Pacific/Kiritimati')", [u.id]);
      const localToday = (await q<{ d: string }>(admin, "select to_char((now() at time zone 'Pacific/Kiritimati')::date, 'YYYY-MM-DD') d")).rows[0].d;
      const r = await rows(u, 3);
      expect(r[r.length - 1].day).toBe(localToday);
      expect(r.find((d) => d.day === localToday)!.xp).toBe(7);
      expect(r.reduce((a, d) => a + d.xp, 0)).toBe(7);
    });

    it("clamps the range, is private per user, and is closed to anon", async () => {
      const a = await newUser();
      const b = await newUser();
      expect(await rows(a, 0)).toHaveLength(1);
      expect(await rows(a, 100000)).toHaveLength(180);
      await q(a.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250)", [a.id, await dayOf()]);
      expect((await rows(b, 7)).every((d) => d.water_ml === 0)).toBe(true);
      await expect(rpc(anon, "get_daily_activity", 7)).rejects.toThrow(DENIED);
    });
  });

  describe("account deletion", () => {
    it("takes exactly one argument (no user id) and refuses without the exact confirmation", async () => {
      const args = await q<{ names: string[] }>(admin, "select proargnames names from pg_proc where proname = 'delete_my_account' and pronamespace = 'public'::regnamespace");
      expect(args.rows[0].names).toEqual(["p_confirm"]);
      const u = await newUser();
      for (const bad of ["", "delete my account", "yes", "DELETE"]) {
        await expect(rpc(u.actor, "delete_my_account", bad), bad).rejects.toThrow(/DELETE MY ACCOUNT/);
      }
      await expect(q(u.actor, "select public.delete_my_account(null)")).rejects.toThrow(/DELETE MY ACCOUNT/);
      expect((await q(admin, "select 1 from auth.users where id = $1", [u.id])).rows).toHaveLength(1);
      await expect(rpc(anon, "delete_my_account", "DELETE MY ACCOUNT")).rejects.toThrow(DENIED);
    });

    it("deletes the caller's account and every row they own, XP, claims and badges included, and nobody else's", async () => {
      const a = await newUser();
      const b = await newUser();
      const bHabit = await mkHabit(b);
      const habit = await mkHabit(a);
      for (let i = 0; i < 5; i++) await seedHabitDay(a, habit, await weekDay(i), true);
      await rpc(a.actor, "claim_challenge", "week_habits");
      await rpc(a.actor, "refresh_achievements");
      await q(a.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250)", [a.id, await dayOf()]);
      await q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, 'x')", [a.id, await dayOf()]);

      const tables = ["profiles", "habits", "habit_completions", "xp_events", "challenge_claims", "user_achievements", "water_logs", "journal_entries"];
      const owner = (t: string) => (t === "profiles" ? "id" : "user_id");
      for (const t of tables) {
        const c = await q<{ c: string }>(admin, `select count(*)::text c from ${t} where ${owner(t)} = $1`, [a.id]);
        expect(Number(c.rows[0].c), `${t} before`).toBeGreaterThan(0);
      }
      await rpc(a.actor, "delete_my_account", "DELETE MY ACCOUNT");
      expect((await q(admin, "select 1 from auth.users where id = $1", [a.id])).rows).toHaveLength(0);
      for (const t of tables) {
        const c = await q<{ c: string }>(admin, `select count(*)::text c from ${t} where ${owner(t)} = $1`, [a.id]);
        expect(Number(c.rows[0].c), `${t} after`).toBe(0);
      }
      expect((await q(admin, "select 1 from auth.users where id = $1", [b.id])).rows).toHaveLength(1);
      expect((await q(admin, "select 1 from habits where id = $1", [bHabit])).rows).toHaveLength(1);
    });
  });

  it("the data export covers every table that holds per-user data (a new table cannot silently drop out)", async () => {
    const r = await q<{ table_name: string }>(
      admin,
      `select distinct c.table_name from information_schema.columns c
       join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
       where c.table_schema = 'public' and c.column_name = 'user_id'`);
    const owned = new Set([...r.rows.map((x) => x.table_name), "profiles"]);
    expect([...owned].sort()).toEqual(EXPORT_TABLES.map((t) => t.table).sort());
  });

  it("every new table has RLS enabled", async () => {
    const r = await q<{ relname: string; relrowsecurity: boolean }>(
      admin, "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.map((t) => t.relname)).toEqual(expect.arrayContaining(["challenges", "challenge_claims", "achievements", "user_achievements"]));
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });
});
