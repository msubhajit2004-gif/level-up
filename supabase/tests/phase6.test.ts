import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const BASE = [
  "0001_init.sql",
  "0002_security_hardening.sql",
  "0003_habits_goals_xp.sql",
  "0004_fitness_nutrition.sql",
  "0005_body_vision.sql",
  "0006_academics_lifestyle.sql",
];
// Default: the 0007 stack, then the same suite on top of 0008 (regression check). PHASE6_MIGRATIONS overrides with one stack.
const STACKS: [string, string[]][] = process.env.PHASE6_MIGRATIONS
  ? [["override", process.env.PHASE6_MIGRATIONS.split(",")]]
  : [
      ["0001-0007", [...BASE, "0007_health_steps.sql"]],
      ["0001-0008", [...BASE, "0007_health_steps.sql", "0008_gamification_analytics.sql"]],
    ];

describe.each(STACKS)("Phase 6 on %s: steps from Health Connect, plus manual entry", (_name, MIGRATIONS) => {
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
  async function newUser(): Promise<U> {
    const id = await signUp(db, `p6u${n++}@example.com`, { display_name: "T" });
    return { id, actor: { kind: "user", id } };
  }
  const day = async (offset = 0) =>
    (await q<{ d: string }>(admin, "select to_char((now() at time zone 'UTC')::date + $1::int, 'YYYY-MM-DD') d", [offset])).rows[0].d;
  const manual = (u: U, d: string, steps: number) => q(u.actor, "select public.log_steps_manual($1::date, $2::int)", [d, steps]);
  const sync = (u: U, days: string[], steps: number[]) =>
    q<{ r: number }>(u.actor, "select public.sync_health_steps($1::date[], $2::int[]) as r", [days, steps]);
  const row = async (u: U, d: string) =>
    (await q<{ steps: number; source: string }>(admin, "select steps, source from daily_steps where user_id = $1 and day = $2", [u.id, d])).rows[0];
  const totalXp = async (u: U) => Number((await q<{ r: string }>(u.actor, "select public.get_total_xp() r")).rows[0].r);

  describe("manual entry", () => {
    it("logs today and the previous 6 days, and logging again replaces the value", async () => {
      const u = await newUser();
      await manual(u, await day(), 1000);
      await manual(u, await day(), 2500);
      await manual(u, await day(-6), 800);
      expect(await row(u, await day())).toEqual({ steps: 2500, source: "manual" });
      expect(await row(u, await day(-6))).toEqual({ steps: 800, source: "manual" });
    });

    it("rejects the future, older days, and out-of-range values", async () => {
      const u = await newUser();
      await expect(manual(u, await day(1), 100)).rejects.toThrow(/previous 6 days/);
      await expect(manual(u, await day(-7), 100)).rejects.toThrow(/previous 6 days/);
      await expect(manual(u, await day(), -1)).rejects.toThrow(/check/i);
      await expect(manual(u, await day(), 200001)).rejects.toThrow(/check/i);
      await expect(q(u.actor, "select public.log_steps_manual(null, 100)")).rejects.toThrow(/previous 6 days/);
    });

    it("direct table writes are closed, for users and for anon", async () => {
      const u = await newUser();
      await manual(u, await day(), 100);
      await expect(q(u.actor, "insert into daily_steps (user_id, day, steps) values ($1, $2, 5)", [u.id, await day(-1)])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update daily_steps set steps = 99999 where user_id = $1", [u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update daily_steps set source = 'health_connect' where user_id = $1", [u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "delete from daily_steps where user_id = $1", [u.id])).rejects.toThrow(DENIED);
      await expect(q(anon, "select public.log_steps_manual(current_date, 1)")).rejects.toThrow(DENIED);
      await expect(q(anon, "select public.sync_health_steps(array[current_date], array[1])")).rejects.toThrow(DENIED);
    });
  });

  describe("Health Connect sync", () => {
    it("writes the batch with source health_connect, reports the count, and records when it synced", async () => {
      const u = await newUser();
      const r = await sync(u, [await day(-2), await day(-1), await day()], [8000, 9500, 3000]);
      expect(r.rows[0].r).toBe(3);
      expect(await row(u, await day(-1))).toEqual({ steps: 9500, source: "health_connect" });
      const p = await q<{ health_synced_at: string | null }>(u.actor, "select health_synced_at from profiles");
      expect(p.rows[0].health_synced_at).not.toBeNull();
    });

    it("measured data replaces manual data for the same day; re-syncing updates it", async () => {
      const u = await newUser();
      await manual(u, await day(), 1200);
      await sync(u, [await day()], [7000]);
      expect(await row(u, await day())).toEqual({ steps: 7000, source: "health_connect" });
      await sync(u, [await day()], [7400]);
      expect(await row(u, await day())).toEqual({ steps: 7400, source: "health_connect" });
    });

    it("manual entry can never overwrite a Health Connect day", async () => {
      const u = await newUser();
      await sync(u, [await day()], [7000]);
      await expect(manual(u, await day(), 1)).rejects.toThrow(/synced from Health Connect/);
      expect(await row(u, await day())).toEqual({ steps: 7000, source: "health_connect" });
    });

    it("a manual entry for a day the sync did not include is left alone and stays editable", async () => {
      const u = await newUser();
      await manual(u, await day(-1), 5000);
      await sync(u, [await day()], [6000]); // no entry for yesterday: Health Connect had no data for it
      expect(await row(u, await day(-1))).toEqual({ steps: 5000, source: "manual" });
      await manual(u, await day(-1), 5200);
      expect(await row(u, await day(-1))).toEqual({ steps: 5200, source: "manual" });
    });

    it("rejects malformed batches", async () => {
      const u = await newUser();
      const d = await day();
      await expect(sync(u, [d, d], [1, 2])).rejects.toThrow(/only once/);
      await expect(sync(u, [d], [1, 2])).rejects.toThrow(/same length/);
      await expect(q(u.actor, "select public.sync_health_steps(null, null)")).rejects.toThrow(/same length/);
      await expect(sync(u, [await day(-31)], [100])).rejects.toThrow(/last 30 days/);
      await expect(sync(u, [await day(1)], [100])).rejects.toThrow(/last 30 days/);
      await expect(sync(u, [d], [-5])).rejects.toThrow(/between 0 and 200000/);
      await expect(sync(u, [d], [200001])).rejects.toThrow(/between 0 and 200000/);
      await expect(q(u.actor, "select public.sync_health_steps(array[$1::date, null], array[1, 2])", [d])).rejects.toThrow(/last 30 days/);
      expect((await sync(u, [], [])).rows[0].r).toBe(0);
      expect((await q(admin, "select 1 from daily_steps where user_id = $1", [u.id])).rows).toHaveLength(0); // nothing partial was written
    });

    it("accepts a full 31-day window but not 32 entries", async () => {
      const u = await newUser();
      const days: string[] = [];
      for (let i = 0; i <= 30; i++) days.push(await day(-i));
      expect((await sync(u, days, days.map((_, i) => 1000 + i))).rows[0].r).toBe(31);
      await expect(q(u.actor, "select public.sync_health_steps(array(select (current_date - g)::date from generate_series(0, 31) g), array(select 1 from generate_series(0, 31)))")).rejects.toThrow(/at most 31/);
    });

    it("is private per user and cannot be used to write someone else's days", async () => {
      const a = await newUser();
      const b = await newUser();
      await sync(a, [await day()], [7000]);
      await sync(b, [await day()], [100]);
      expect(await row(a, await day())).toEqual({ steps: 7000, source: "health_connect" });
      expect((await q(b.actor, "select * from daily_steps")).rows).toHaveLength(1);
      await expect(q(b.actor, "update profiles set health_synced_at = null where id = $1", [b.id])).rejects.toThrow(DENIED);
    });

    it("steps never affect XP", async () => {
      const u = await newUser();
      await sync(u, [await day()], [150000]);
      await manual(u, await day(-1), 150000);
      expect(await totalXp(u)).toBe(0);
      expect((await q(admin, "select 1 from xp_events where user_id = $1", [u.id])).rows).toHaveLength(0);
    });
  });
});
