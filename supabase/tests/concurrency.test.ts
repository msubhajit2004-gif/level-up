import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRealPg, type RealPg } from "./realpg";

/**
 * Concurrency tests on a REAL PostgreSQL server with many simultaneous connections (not the in-process PGlite, which runs
 * one query at a time). Every call below is its own transaction on its own pooled connection, like separate API requests.
 *
 * Tests named "KNOWN RACE" document a verified weakness: they use it.fails, so they pass while the weakness exists and
 * start failing (telling you to remove `.fails`) once a migration fixes it.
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

type Done = { already_completed: boolean; xp_awarded: number };
const settled = <T>(n: number, fn: (i: number) => Promise<T>) => Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i)));
const fulfilled = <T>(r: PromiseSettledResult<T>[]) => r.filter((x): x is PromiseFulfilledResult<T> => x.status === "fulfilled").map((x) => x.value);
const rejected = <T>(r: PromiseSettledResult<T>[]) => r.filter((x): x is PromiseRejectedResult => x.status === "rejected");

describe("real PostgreSQL: simultaneous connections", () => {
  let db: RealPg;
  let n = 0;

  beforeAll(async () => {
    db = await startRealPg(ALL, 60);
  }, 180_000);
  afterAll(async () => {
    await db?.stop();
  }, 60_000);

  const user = () => db.signUp(`conc${n++}@example.com`, { display_name: "T" });
  const insertHabit = async (u: string, title = "H") =>
    (await db.asUser<{ id: string }>(u, "insert into habits (user_id, title) values ($1, $2) returning id", [u, title])).rows[0].id;
  const insertGoal = async (u: string, title = "G") =>
    (await db.asUser<{ id: string }>(u, "insert into goals (user_id, title) values ($1, $2) returning id", [u, title])).rows[0].id;
  const complete = (u: string, fn: "complete_habit" | "complete_goal", id: string) =>
    db.asUser<{ r: Done }>(u, `select public.${fn}($1) as r`, [id]).then((x) => x.rows[0].r);
  const scalar = async (sql: string, params: unknown[] = []) => Number(Object.values((await db.admin(sql, params)).rows[0])[0]);
  const totalXp = (u: string) => scalar("select coalesce(sum(amount),0) from xp_events where user_id = $1", [u]);

  it("40 connections completing the same habit award XP exactly once", async () => {
    const u = await user();
    const h = await insertHabit(u);
    const res = await settled(40, () => complete(u, "complete_habit", h));
    expect(rejected(res), "no request may error").toHaveLength(0);
    const ok = fulfilled(res);
    expect(ok.filter((r) => !r.already_completed)).toHaveLength(1);
    expect(ok.reduce((a, r) => a + r.xp_awarded, 0)).toBe(10);
    expect(await scalar("select count(*) from habit_completions where habit_id = $1", [h])).toBe(1);
    expect(await scalar("select count(*) from xp_events where user_id = $1", [u])).toBe(1);
  });

  it("30 connections completing the same goal award XP exactly once", async () => {
    const u = await user();
    const g = await insertGoal(u);
    const res = await settled(30, () => complete(u, "complete_goal", g));
    expect(rejected(res)).toHaveLength(0);
    expect(fulfilled(res).filter((r) => !r.already_completed)).toHaveLength(1);
    expect(await totalXp(u)).toBe(50);
  });

  it("the goal XP cap (100 per 24h) holds when 12 different goals are completed at the same moment", async () => {
    const u = await user();
    const goals: string[] = [];
    for (let i = 0; i < 12; i++) goals.push(await insertGoal(u, `G${i}`));
    const res = await settled(goals.length, (i) => complete(u, "complete_goal", goals[i]));
    expect(rejected(res)).toHaveLength(0);
    expect(await totalXp(u), "exactly two 50 XP awards fit under the cap").toBe(100);
    expect(await scalar("select count(*) from goals where user_id = $1 and completed_at is not null", [u]), "every goal is still completed").toBe(12);
  });

  it("the habit XP cap (200 per 24h) holds when 20 habits are completed at the same moment", async () => {
    const u = await user();
    const hs: string[] = [];
    for (let i = 0; i < 20; i++) hs.push(await insertHabit(u, `H${i}`));
    const res = await settled(20, (i) => complete(u, "complete_habit", hs[i]));
    expect(rejected(res)).toHaveLength(0);
    expect(await totalXp(u)).toBe(200);
    expect(await scalar("select count(*) from habit_completions where user_id = $1", [u])).toBe(20);
  });

  it("a storm of mixed complete / uncomplete calls leaves XP and completions perfectly consistent", async () => {
    const u = await user();
    const hs: string[] = [];
    for (let i = 0; i < 5; i++) hs.push(await insertHabit(u, `S${i}`));
    const ops = Array.from({ length: 150 }, (_, i) => ({ h: hs[i % 5], complete: (i * 7) % 3 !== 0 }));
    const res = await settled<unknown>(ops.length, (i) =>
      ops[i].complete ? complete(u, "complete_habit", ops[i].h) : db.asUser(u, "select public.uncomplete_habit($1)", [ops[i].h]),
    );
    expect(rejected(res).map((r) => String(r.reason))).toEqual([]);
    const completions = await scalar("select count(*) from habit_completions where user_id = $1", [u]);
    const xpRows = await scalar("select count(*) from xp_events where user_id = $1", [u]);
    expect(xpRows, "one XP row per surviving completion, never more").toBe(completions);
    expect(await totalXp(u)).toBe(completions * 10);
    expect(await scalar("select count(*) from xp_events x where x.user_id = $1 and x.habit_completion_id is not null and not exists (select 1 from habit_completions c where c.id = x.habit_completion_id)", [u]), "no orphan XP rows").toBe(0);
    expect(await scalar("select count(*) from habit_completions c where c.user_id = $1 and not exists (select 1 from xp_events x where x.habit_completion_id = c.id)", [u]), "no completion without its XP while under the cap").toBe(0);
  });

  it("12 users working at once never see or change each other's data", async () => {
    const us = await Promise.all(Array.from({ length: 12 }, () => user()));
    await Promise.all(
      us.map(async (u) => {
        const hs = await Promise.all([insertHabit(u, "a"), insertHabit(u, "b"), insertHabit(u, "c")]);
        const g = await insertGoal(u);
        await Promise.all([...hs.map((h) => complete(u, "complete_habit", h)), complete(u, "complete_goal", g)]);
      }),
    );
    for (const u of us) {
      expect(await totalXp(u)).toBe(80);
      expect(await scalar("select count(*) from habits where user_id = $1", [u])).toBe(3);
      expect((await db.asUser(u, "select * from xp_events")).rows, "RLS shows only the caller's rows").toHaveLength(4);
    }
  });

  it("30 simultaneous account-less retries of refresh_achievements unlock each badge exactly once", async () => {
    const u = await user();
    const h = await insertHabit(u);
    await complete(u, "complete_habit", h); // earns the 'first_habit' badge
    const res = await settled(25, () => db.asUser<{ r: string[] }>(u, "select public.refresh_achievements() as r"));
    expect(rejected(res).map((r) => String(r.reason))).toEqual([]);
    const newKeys = fulfilled(res).flatMap((x) => x.rows[0].r);
    expect(newKeys.filter((k) => k === "first_habit"), "reported as new exactly once").toHaveLength(1);
    expect(await scalar("select count(*) from user_achievements where user_id = $1 and key = 'first_habit'", [u])).toBe(1);
  });

  it("claiming the same weekly challenge from 15 connections pays once", async () => {
    const u = await user();
    const ch = (await db.admin<{ key: string; metric: string; target: number }>("select key, metric, target from challenges where metric = 'workouts' limit 1")).rows[0];
    expect(ch, "a workouts challenge exists").toBeTruthy();
    // Give the user `target` paid workouts today (server-side setup, as the RPCs would have produced them).
    for (let i = 0; i < ch.target; i++) {
      const w = (await db.admin<{ id: string }>("insert into workouts (user_id, day, kind, title, duration_min) values ($1, (now() at time zone 'UTC')::date, 'cardio', $2, 30) returning id", [u, `w${i}`])).rows[0].id;
      await db.admin("insert into xp_events (user_id, amount, source, workout_id) values ($1, 20, 'workout', $2)", [u, w]);
    }
    const before = await totalXp(u);
    const res = await settled(15, () => db.asUser<{ r: { already_claimed: boolean; xp_awarded: number } }>(u, "select public.claim_challenge($1) as r", [ch.key]));
    expect(rejected(res).map((r) => String(r.reason))).toEqual([]);
    expect(fulfilled(res).filter((x) => !x.rows[0].r.already_claimed)).toHaveLength(1);
    expect(await scalar("select count(*) from challenge_claims where user_id = $1", [u])).toBe(1);
    expect(await totalXp(u) - before).toBe(await scalar("select amount from xp_rules where source = 'challenge'"));
  });

  it("only one focus session can be in progress even when 10 start at once", async () => {
    const u = await user();
    const res = await settled(10, () => db.asUser(u, "select public.start_focus_session(25)"));
    expect(fulfilled(res)).toHaveLength(1);
    expect(rejected(res)).toHaveLength(9);
    expect(await scalar("select count(*) from focus_sessions where user_id = $1 and completed_at is null and abandoned_at is null", [u])).toBe(1);
  });

  it("logging weight 10 times at once for the same day keeps one row", async () => {
    const u = await user();
    const day = (await db.admin<{ d: string }>("select to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD') d")).rows[0].d;
    const res = await settled(10, (i) => db.asUser(u, "select public.log_weight($1::date, $2)", [day, 70 + i]));
    expect(rejected(res).map((r) => String(r.reason))).toEqual([]);
    expect(await scalar("select count(*) from weight_logs where user_id = $1", [u])).toBe(1);
  });

  it("changing the timezone from 10 connections at once applies exactly one change", async () => {
    const u = await user();
    const zones = ["Asia/Tokyo", "Europe/Paris", "America/Chicago", "Australia/Sydney", "Africa/Cairo", "Asia/Dubai", "Europe/London", "America/Denver", "Asia/Seoul", "Pacific/Auckland"];
    const res = await settled(zones.length, (i) => db.asUser(u, "select public.set_timezone($1)", [zones[i]]));
    expect(fulfilled(res)).toHaveLength(1);
    const tz = (await db.admin<{ timezone: string }>("select timezone from profiles where id = $1", [u])).rows[0].timezone;
    expect(zones).toContain(tz);
  });

  // ------------------------------------------------------------------ KNOWN RACES (count-then-insert triggers without a lock)
  it.fails("KNOWN RACE: the 20-active-habit limit can be exceeded by simultaneous inserts", async () => {
    const u = await user();
    for (let i = 0; i < 15; i++) await insertHabit(u, `base${i}`);
    await settled(40, (i) => insertHabit(u, `race${i}`)); // measured: reaches about 30 active
    expect(await scalar("select count(*) from habits where user_id = $1 and archived_at is null", [u])).toBeLessThanOrEqual(20);
  });

  it.fails("KNOWN RACE: the 50-active-goal limit can be exceeded by simultaneous inserts", async () => {
    const u = await user();
    for (let i = 0; i < 45; i++) await db.admin("insert into goals (user_id, title) values ($1, $2)", [u, `base${i}`]);
    await settled(20, (i) => insertGoal(u, `race${i}`));
    expect(await scalar("select count(*) from goals where user_id = $1 and completed_at is null", [u])).toBeLessThanOrEqual(50);
  });

  it.fails("KNOWN RACE: the 10-workouts-per-day limit can be exceeded by simultaneous log_workout calls", async () => {
    const u = await user();
    await settled(20, (i) => db.asUser(u, "select public.log_workout('cardio', $1, 20)", [`w${i}`]));
    expect(await scalar("select count(*) from workouts where user_id = $1", [u])).toBeLessThanOrEqual(10);
  });
});
