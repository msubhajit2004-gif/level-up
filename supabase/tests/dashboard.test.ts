import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activeAreas, activityStreak, heatLevel, heatmapWeeks, type DayActivity } from "../../packages/shared/src/progress";
import { computeStreak } from "../../packages/shared/src/streak";
import { addDays } from "../../packages/shared/src/dates";
import { as, createDb, signUp, type Actor } from "./harness";

/**
 * Dashboard / progress calculations checked against the actual records.
 *
 * Method: insert known rows (server-side, as admin), call the real database functions as the user, and compare with an
 * independent calculation done here in JavaScript with Intl (a different implementation of "which local day is this
 * instant in"). Boundaries are tested at 00:00:00 and 23:59:59 local time on EVERY day of the window, so any daylight-saving
 * change inside it is covered without hard-coding dates.
 */
const ALL = [
  "0001_init.sql",
  "0002_security_hardening.sql",
  "0003_habits_goals_xp.sql",
  "0004_fitness_nutrition.sql",
  "0005_body_vision.sql",
  "0006_academics_lifestyle.sql",
  "0007_health_steps.sql",
  "0008_gamification_analytics.sql",
];
const ZONES = ["UTC", "Asia/Kolkata", "Asia/Kathmandu", "Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Los_Angeles", "Australia/Lord_Howe", "Europe/London"];

// ---- independent date helpers (Intl, not the database)
function tzOffsetMin(tz: string, atUtcMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(atUtcMs));
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return (Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - atUtcMs) / 60000;
}
/** The UTC instant (ms) at which the wall clock in `tz` reads y-m-d h:mi:s. */
function localToUtc(iso: string, h: number, mi: number, s: number, tz: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi, s);
  const first = guess - tzOffsetMin(tz, guess) * 60000;
  return guess - tzOffsetMin(tz, first) * 60000;
}
function localDate(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
const mondayOf = (iso: string) => addDays(iso, -((new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7));
const iso = (ms: number) => new Date(ms).toISOString();

describe("dashboard calculations against the actual records", () => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };

  beforeAll(async () => {
    db = await createDb(ALL);
    await as(db, admin, "insert into foods (fdc_id, description, kcal_100g, protein_100g, carbs_100g, fat_100g, source) values (1, 'Test food', 100, 10, 10, 10, 'test')");
  }, 60_000);
  afterAll(() => db.close());

  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  async function newUser(tz: string) {
    const id = await signUp(db, `dash${n++}@example.com`, { display_name: "T" });
    const actor: Actor = { kind: "user", id };
    if (tz !== "UTC") await q(actor, "select public.set_timezone($1)", [tz]);
    const today = (await q<{ d: string }>(admin, "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') d", [tz])).rows[0].d;
    return { id, actor, tz, today };
  }
  const habit = async (u: { id: string }, title: string) =>
    (await q<{ id: string }>(admin, "insert into habits (user_id, title) values ($1, $2) returning id", [u.id, title])).rows[0].id;

  // ------------------------------------------------------------------ daily activity (the contribution graph source)
  describe.each(ZONES)("get_daily_activity in %s", (tz) => {
    it("every day's numbers equal an independent calculation, including events one second either side of local midnight", async () => {
      const u = await newUser(tz);
      const days = Array.from({ length: 14 }, (_, i) => addDays(u.today, -(13 - i)));
      const h1 = await habit(u, "one");
      const h2 = await habit(u, "two");
      const exp = new Map<string, DayActivity>(days.map((d) => [d, { day: d, habits_done: 0, workouts: 0, focus_minutes: 0, meals_kcal: 0, water_ml: 0, sleep_min: 0, mood_avg: null, steps: null, xp: 0 }]));
      const moods = new Map<string, number[]>();

      days.forEach((d, i) => {
        const e = exp.get(d)!;
        // plain `day` columns, with a different pattern each day so no two days look alike
        if (i % 2 === 0) { void q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3)", [h1, u.id, d]); e.habits_done += 1; }
        if (i % 3 === 0) { void q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3)", [h2, u.id, d]); e.habits_done += 1; }
        if (i % 4 === 1) { void q(admin, "insert into workouts (user_id, day, kind, title, duration_min) values ($1,$2,'cardio','w',30)", [u.id, d]); e.workouts += 1; }
        if (i % 5 === 2) { void q(admin, "insert into water_logs (user_id, day, ml) values ($1,$2,250),($1,$2,500)", [u.id, d]); e.water_ml += 750; }
        if (i % 3 === 1) { void q(admin, "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1,$2,'lunch',1,200)", [u.id, d]); e.meals_kcal += 200; }
        if (i % 4 === 3) { void q(admin, "insert into daily_steps (user_id, day, steps) values ($1,$2,$3)", [u.id, d, 1000 * (i + 1)]); e.steps = 1000 * (i + 1); }
        if (i % 6 === 5) { void q(admin, "insert into mood_logs (user_id, day, mood) values ($1,$2,2),($1,$2,5)", [u.id, d]); moods.set(d, [2, 5]); }
        if (i % 7 === 6) {
          const woke = localToUtc(d, 7, 0, 0, tz);
          void q(admin, "insert into sleep_logs (user_id, day, slept_at, woke_at) values ($1,$2,$3,$4)", [u.id, d, iso(woke - 8 * 3600_000), iso(woke)]);
          e.sleep_min += 480;
        }
        // instants one second either side of local midnight: bucketed by the user's LOCAL day
        const start = localToUtc(d, 0, 0, 0, tz);
        const end = localToUtc(d, 23, 59, 59, tz);
        void q(admin, "insert into xp_events (user_id, amount, source, created_at) values ($1, 1, 'habit', $2), ($1, 2, 'habit', $3)", [u.id, iso(start), iso(end)]);
        exp.get(localDate(start, tz))!.xp += 1; // normally d itself; on a DST day the oracle decides
        exp.get(localDate(end, tz))!.xp += 2;
        void q(admin, "insert into focus_sessions (user_id, planned_minutes, started_at, completed_at, credited_minutes) values ($1, 25, $2, $3, 25)", [u.id, iso(start - 1500_000), iso(start + 30_000)]);
        exp.get(localDate(start + 30_000, tz))!.focus_minutes += 25;
      });
      // the inserts above were queued with void; wait for them by running one more admin query on the same connection
      await q(admin, "select 1");
      for (const [d, m] of moods) exp.get(d)!.mood_avg = m.reduce((a, b) => a + b, 0) / m.length;

      const got = (await q<Record<string, unknown>>(u.actor, "select to_char(day,'YYYY-MM-DD') as day, habits_done, workouts, focus_minutes, meals_kcal, water_ml, sleep_min, mood_avg, steps, xp from public.get_daily_activity(14)")).rows;
      expect(got).toHaveLength(14);
      expect(got.map((r) => String(r.day)), "ascending, one row per local day ending today").toEqual(days);
      for (const r of got) {
        const e = exp.get(String(r.day))!;
        const label = `${tz} ${r.day}`;
        expect(Number(r.habits_done), `${label} habits`).toBe(e.habits_done);
        expect(Number(r.workouts), `${label} workouts`).toBe(e.workouts);
        expect(Number(r.water_ml), `${label} water`).toBe(e.water_ml);
        expect(Number(r.meals_kcal), `${label} kcal`).toBeCloseTo(e.meals_kcal, 1);
        expect(Number(r.sleep_min), `${label} sleep`).toBe(e.sleep_min);
        expect(Number(r.focus_minutes), `${label} focus`).toBe(e.focus_minutes);
        expect(Number(r.xp), `${label} xp`).toBe(e.xp);
        expect(r.steps == null ? null : Number(r.steps), `${label} steps`).toBe(e.steps);
        expect(r.mood_avg == null ? null : Number(r.mood_avg), `${label} mood`).toBe(e.mood_avg);
      }
    }, 120_000);
  });

  it("the XP shown per day always adds up to the XP ledger and the total", async () => {
    const u = await newUser("Asia/Kolkata");
    for (let i = 0; i < 20; i++) {
      await q(admin, "insert into xp_events (user_id, amount, source, created_at) values ($1, $2, 'habit', now() - ($3 || ' hours')::interval)", [u.id, 10, String(i * 13)]);
    }
    const perDay = (await q<{ xp: number }>(u.actor, "select xp from public.get_daily_activity(30)")).rows.reduce((a, r) => a + Number(r.xp), 0);
    const total = Number((await q<{ t: string }>(u.actor, "select public.get_total_xp() t")).rows[0].t);
    expect(perDay).toBe(total);
    expect(total).toBe(200);
  });

  it("the window argument is clamped (null -> 30, 0 -> 1, 9999 -> 180) and never leaks other users' days", async () => {
    const a = await newUser("UTC");
    const b = await newUser("UTC");
    await q(admin, "insert into water_logs (user_id, day, ml) values ($1, $2, 500)", [b.id, b.today]);
    const len = async (arg: string) => (await q(a.actor, `select * from public.get_daily_activity(${arg})`)).rows.length;
    expect(await len("null")).toBe(30);
    expect(await len("0")).toBe(1);
    expect(await len("-5")).toBe(1);
    expect(await len("9999")).toBe(180);
    const rows = (await q<{ water_ml: number }>(a.actor, "select water_ml from public.get_daily_activity(30)")).rows;
    expect(rows.every((r) => Number(r.water_ml) === 0), "user A sees none of user B's water").toBe(true);
    await expect(q({ kind: "anon" }, "select * from public.get_daily_activity(7)")).rejects.toThrow(/permission denied|not authenticated/i);
  });

  // ------------------------------------------------------------------ the shared dashboard maths, fed with real database output
  it("heat levels, activity streak and heatmap columns computed from real daily-activity rows match the records", async () => {
    const u = await newUser("America/Los_Angeles");
    const t = u.today;
    // active on today-1, today-2, today-3 (streak of 3 ending yesterday), gap on today-4, active today-5
    await q(admin, "insert into water_logs (user_id, day, ml) values ($1,$2,300),($1,$3,300),($1,$4,300),($1,$5,300)", [u.id, addDays(t, -1), addDays(t, -2), addDays(t, -3), addDays(t, -5)]);
    await q(admin, "insert into mood_logs (user_id, day, mood) values ($1,$2,4)", [u.id, addDays(t, -2)]);
    const h = await habit(u, "x");
    await q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3)", [h, u.id, addDays(t, -2)]);
    const rows = (await q<Record<string, unknown>>(u.actor, "select to_char(day,'YYYY-MM-DD') as day, habits_done, workouts, focus_minutes, meals_kcal, water_ml, sleep_min, mood_avg, steps, xp from public.get_daily_activity(30)")).rows.map<DayActivity>((r) => ({
      day: String(r.day), habits_done: Number(r.habits_done), workouts: Number(r.workouts), focus_minutes: Number(r.focus_minutes), meals_kcal: Number(r.meals_kcal),
      water_ml: Number(r.water_ml), sleep_min: Number(r.sleep_min), mood_avg: r.mood_avg == null ? null : Number(r.mood_avg), steps: r.steps == null ? null : Number(r.steps), xp: Number(r.xp),
    }));
    const by = new Map(rows.map((r) => [r.day, r]));
    expect(activeAreas(by.get(addDays(t, -2))!), "water + mood + habit").toBe(3);
    expect(heatLevel(by.get(addDays(t, -2))!)).toBe(3);
    expect(heatLevel(by.get(addDays(t, -1))!)).toBe(1);
    expect(heatLevel(by.get(addDays(t, -4))!)).toBe(0);
    expect(activityStreak(rows, t), "today empty but yesterday active: the streak is alive").toBe(3);
    // the same rows seen from a later 'today' (nothing logged yesterday or today): the streak is over
    expect(activityStreak(rows.filter((r) => r.day <= addDays(t, -4)), addDays(t, -2))).toBe(0);
    const weeks = heatmapWeeks(rows);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    const flat = weeks.flat().filter(Boolean) as DayActivity[];
    expect(flat.map((d) => d.day)).toEqual(rows.map((r) => r.day));
    const firstDow = (new Date(rows[0].day + "T00:00:00Z").getUTCDay() + 6) % 7;
    expect(weeks[0].slice(0, firstDow).every((c) => c === null), "weeks start on Monday").toBe(true);
  });

  // ------------------------------------------------------------------ streaks
  it("the longest habit streak in the database equals an independent calculation, and the shared current streak agrees", async () => {
    const u = await newUser("UTC");
    const hs = [await habit(u, "a"), await habit(u, "b"), await habit(u, "c")];
    // deterministic pseudo-random patterns over 60 days ending today
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const sets = hs.map(() => new Set<string>());
    for (let i = 0; i < 60; i++) {
      const d = addDays(u.today, -i);
      hs.forEach((_, k) => { if (rnd() < 0.7) sets[k].add(d); });
    }
    for (let k = 0; k < hs.length; k++) {
      for (const d of sets[k]) await q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3)", [hs[k], u.id, d]);
    }
    const longest = (set: Set<string>) => {
      let best = 0;
      for (const d of set) {
        if (set.has(addDays(d, -1))) continue; // only start counting at the beginning of a run
        let len = 0;
        for (let c = d; set.has(c); c = addDays(c, 1)) len++;
        best = Math.max(best, len);
      }
      return best;
    };
    const expected = Math.max(...sets.map(longest));
    const m = (await q<{ metric: string; value: string }>(admin, "select * from public.achievement_metrics($1)", [u.id])).rows.find((r) => r.metric === "longest_habit_streak")!;
    expect(Number(m.value)).toBe(expected);

    // current streak (shared TS) vs a plain loop
    for (const set of sets) {
      let cursor = set.has(u.today) ? u.today : addDays(u.today, -1);
      let ref = 0;
      while (set.has(cursor)) { ref++; cursor = addDays(cursor, -1); }
      expect(computeStreak(set, u.today)).toBe(ref);
    }
    // total completions metric equals the rows
    const total = (await q<{ metric: string; value: string }>(admin, "select * from public.achievement_metrics($1)", [u.id])).rows.find((r) => r.metric === "habit_completions")!;
    expect(Number(total.value)).toBe(sets.reduce((a, s) => a + s.size, 0));
  }, 120_000);

  // ------------------------------------------------------------------ Monday-to-Sunday weeks
  describe.each(ZONES)("weekly challenge boundaries in %s", (tz) => {
    it("the challenge week is the user's local Monday, and only that Monday-to-Sunday counts", async () => {
      const u = await newUser(tz);
      const monday = mondayOf(u.today);
      const sundayBefore = addDays(monday, -1);
      const mondayAfter = addDays(monday, 7);

      const wk = (await q<{ d: string }>(admin, "select to_char(public.challenge_week($1), 'YYYY-MM-DD') d", [u.id])).rows[0].d;
      expect(wk, "database week start equals the local Monday").toBe(monday);

      // workouts: one on each day of this week (all count), plus the Sunday before and the Monday after (must not count)
      const wDays = [sundayBefore, ...Array.from({ length: 7 }, (_, i) => addDays(monday, i)), mondayAfter];
      for (const d of wDays) {
        const w = (await q<{ id: string }>(admin, "insert into workouts (user_id, day, kind, title, duration_min) values ($1,$2,'cardio','w',30) returning id", [u.id, d])).rows[0].id;
        await q(admin, "insert into xp_events (user_id, amount, source, workout_id) values ($1, 20, 'workout', $2)", [u.id, w]);
      }
      // focus minutes: 23:59:59 Sunday-before and 00:00:01 Monday-after are OUTSIDE; 00:00:01 Monday and 23:59:59 Sunday are INSIDE
      const focus = [
        { at: localToUtc(sundayBefore, 23, 59, 59, tz), min: 11, inside: false },
        { at: localToUtc(monday, 0, 0, 1, tz), min: 25, inside: true },
        { at: localToUtc(addDays(monday, 6), 23, 59, 59, tz), min: 30, inside: true },
        { at: localToUtc(mondayAfter, 0, 0, 1, tz), min: 13, inside: false },
      ];
      for (const f of focus) {
        const s = (await q<{ id: string }>(admin, "insert into focus_sessions (user_id, planned_minutes, started_at, completed_at, credited_minutes) values ($1, 25, $2, $3, $4) returning id", [u.id, iso(f.at - 1500_000), iso(f.at), f.min])).rows[0].id;
        await q(admin, "insert into xp_events (user_id, amount, source, focus_session_id) values ($1, 5, 'focus', $2)", [u.id, s]);
      }
      // habit days: completions on Sunday-before and Monday-after must not count; two on Monday count as ONE day
      const h = await habit(u, "wk");
      const h2 = await habit(u, "wk2");
      for (const [hid, d] of [[h, sundayBefore], [h, monday], [h2, monday], [h, addDays(monday, 3)], [h, mondayAfter]] as const) {
        const c = (await q<{ id: string }>(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3) returning id", [hid, u.id, d])).rows[0].id;
        await q(admin, "insert into xp_events (user_id, amount, source, habit_completion_id) values ($1, 10, 'habit', $2)", [u.id, c]);
      }

      const prog = new Map((await q<{ key: string; progress: number; week_start: string; week_end: string }>(u.actor, "select key, progress, to_char(week_start,'YYYY-MM-DD') week_start, to_char(week_end,'YYYY-MM-DD') week_end from public.get_challenges()")).rows.map((r) => [r.key, r]));
      const metrics = new Map((await q<{ key: string; metric: string }>(admin, "select key, metric from challenges")).rows.map((r) => [r.metric, r.key]));
      const byMetric = (m: string) => prog.get(metrics.get(m)!)!;
      expect(byMetric("workouts").progress, "7 workouts inside the week, the 2 outside ignored").toBe(7);
      expect(byMetric("focus_minutes").progress, "only the two inside the week").toBe(55);
      expect(byMetric("habit_days").progress, "Monday (2 habits) + Thursday = 2 distinct days").toBe(2);
      for (const r of prog.values()) {
        expect(r.week_start).toBe(monday);
        expect(r.week_end).toBe(addDays(monday, 6));
      }
    }, 120_000);
  });

  it("the week rolls over exactly at local Monday 00:00: the same instant is a different challenge week in different zones", async () => {
    // Pure oracle check of the rule the database uses: Monday of the local date. Pick the next local Monday 00:00:00 for Kiritimati
    // (UTC+14); one second earlier it is still the previous week there, and in Pago_Pago (UTC-11) it is still the previous week too.
    const tz = "Pacific/Kiritimati";
    const todayK = localDate(Date.now(), tz);
    const nextMonday = addDays(mondayOf(todayK), 7);
    const justAfter = localToUtc(nextMonday, 0, 0, 0, tz);
    expect(mondayOf(localDate(justAfter, tz))).toBe(nextMonday);
    expect(mondayOf(localDate(justAfter - 1000, tz))).toBe(addDays(nextMonday, -7));
    expect(mondayOf(localDate(justAfter, "Pacific/Pago_Pago"))).toBe(addDays(nextMonday, -7));
    // and the SQL expression the database uses agrees with that oracle at these exact instants
    for (const ms of [justAfter - 1000, justAfter, justAfter + 1000]) {
      for (const z of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]) {
        const sql = (await q<{ d: string }>(admin, "select to_char(date_trunc('week', $1::timestamptz at time zone $2)::date, 'YYYY-MM-DD') d", [iso(ms), z])).rows[0].d;
        expect(sql, `${z} @ ${iso(ms)}`).toBe(mondayOf(localDate(ms, z)));
      }
    }
  });
});
