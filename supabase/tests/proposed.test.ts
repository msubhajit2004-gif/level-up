import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startRealPg, type RealPg } from "./realpg";

/**
 * Applies the PROPOSED hardening (supabase/proposals/0009_...sql, not a migration) to a throwaway real PostgreSQL and checks
 * that it closes the races found in concurrency.test.ts, still allows normal use up to each limit, and revokes TRUNCATE.
 * Nothing here touches supabase/migrations or any real database.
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
  "proposals/0009_proposed_concurrency_hardening.sql",
];
const settled = <T>(n: number, fn: (i: number) => Promise<T>) => Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i)));

describe("proposed concurrency hardening, on a real PostgreSQL", () => {
  let db: RealPg;
  let n = 0;
  beforeAll(async () => {
    db = await startRealPg(ALL, 60);
  }, 180_000);
  afterAll(async () => {
    await db?.stop();
  }, 60_000);
  const user = () => db.signUp(`prop${n++}@example.com`, {});
  const scalar = async (sql: string, p: unknown[] = []) => Number(Object.values((await db.admin(sql, p)).rows[0])[0]);

  it("active habits: 40 simultaneous inserts stop exactly at 20", async () => {
    const u = await user();
    for (let i = 0; i < 15; i++) await db.asUser(u, "insert into habits (user_id, title) values ($1,$2)", [u, `b${i}`]);
    await settled(40, (i) => db.asUser(u, "insert into habits (user_id, title) values ($1,$2)", [u, `r${i}`]));
    expect(await scalar("select count(*) from habits where user_id = $1 and archived_at is null", [u])).toBe(20);
  });

  it("active goals: 30 simultaneous inserts stop exactly at 50", async () => {
    const u = await user();
    for (let i = 0; i < 45; i++) await db.admin("insert into goals (user_id, title) values ($1,$2)", [u, `b${i}`]);
    await settled(30, (i) => db.asUser(u, "insert into goals (user_id, title) values ($1,$2)", [u, `r${i}`]));
    expect(await scalar("select count(*) from goals where user_id = $1 and completed_at is null", [u])).toBe(50);
  });

  it("workouts: 25 simultaneous log_workout calls stop exactly at 10 for the day", async () => {
    const u = await user();
    await settled(25, (i) => db.asUser(u, "select public.log_workout('cardio', $1, 20)", [`w${i}`]));
    expect(await scalar("select count(*) from workouts where user_id = $1", [u])).toBe(10);
  });

  it("daily row limit (mood_logs, 10/day): 30 simultaneous inserts stop exactly at 10", async () => {
    const u = await user();
    await settled(30, () => db.asUser(u, "insert into mood_logs (user_id, day, mood) values ($1, (now() at time zone 'UTC')::date, 3)", [u]));
    expect(await scalar("select count(*) from mood_logs where user_id = $1", [u])).toBe(10);
  });

  it("per-user row limit (subjects, 30 active): 50 simultaneous inserts stop exactly at 30", async () => {
    const u = await user();
    await settled(50, (i) => db.asUser(u, "insert into subjects (user_id, name) values ($1,$2)", [u, `s${i}`]));
    expect(await scalar("select count(*) from subjects where user_id = $1 and archived_at is null", [u])).toBe(30);
  });

  it("routine steps: 40 simultaneous inserts stop exactly at 20", async () => {
    const u = await user();
    const r = (await db.asUser<{ id: string }>(u, "insert into routines (user_id, name, period) values ($1,'r','morning') returning id", [u])).rows[0].id;
    await settled(40, (i) => db.asUser(u, "insert into routine_steps (user_id, routine_id, title, position) values ($1,$2,$3,$4)", [u, r, `s${i}`, i % 100]));
    expect(await scalar("select count(*) from routine_steps where routine_id = $1", [r])).toBe(20);
  });

  it("normal use is unchanged: sequential inserts reach the limit and the next one is refused with the same message", async () => {
    const u = await user();
    for (let i = 0; i < 20; i++) await db.asUser(u, "insert into habits (user_id, title) values ($1,$2)", [u, `h${i}`]);
    await expect(db.asUser(u, "insert into habits (user_id, title) values ($1,'one more')", [u])).rejects.toThrow(/Active habit limit \(20\) reached/);
    for (let i = 0; i < 10; i++) await db.asUser(u, "select public.log_workout('cardio', $1, 20)", [`w${i}`]);
    await expect(db.asUser(u, "select public.log_workout('cardio', 'x', 20)")).rejects.toThrow(/daily limit of 10 workouts/);
  });

  it("different users never block or limit each other under load", async () => {
    const us = await Promise.all(Array.from({ length: 10 }, () => user()));
    const res = await Promise.all(us.map((u) => settled(8, (i) => db.asUser(u, "insert into habits (user_id, title) values ($1,$2)", [u, `h${i}`]))));
    for (const r of res) expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    for (const u of us) expect(await scalar("select count(*) from habits where user_id = $1", [u])).toBe(8);
  });

  it("the signed-in role can no longer TRUNCATE (or hold REFERENCES/TRIGGER on) any table", async () => {
    const rows = (await db.admin("select table_name, privilege_type from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')")).rows;
    expect(rows).toEqual([]);
    const u = await user();
    await db.admin("insert into xp_events (user_id, amount, source) values ($1, 10, 'habit')", [u]);
    const c = await db.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role authenticated");
      await expect(c.query("truncate table xp_events")).rejects.toThrow(/permission denied/i);
    } finally {
      await c.query("rollback").catch(() => undefined);
      c.release();
    }
    expect(await scalar("select count(*) from xp_events where user_id = $1", [u])).toBe(1);
  });

  it("the XP cap query can use the new index", async () => {
    const u = await user();
    await db.admin("insert into xp_events (user_id, amount, source, created_at) select $1, 10, 'habit', now() - (g || ' minutes')::interval - interval '2 days' from generate_series(1, 30000) g", [u]);
    await db.admin("analyze xp_events");
    const sql = `explain select sum(amount) from xp_events where user_id = '${u}' and source = 'habit' and created_at > now() - interval '24 hours'`;
    const plan = (await db.admin<Record<string, string>>(sql)).rows.map((r) => Object.values(r)[0]).join("\n");
    expect(plan).toMatch(/xp_events_user_source_created_idx/);
  });
});
