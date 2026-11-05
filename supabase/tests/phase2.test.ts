import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const BASE = ["0001_init.sql", "0002_security_hardening.sql", "0003_habits_goals_xp.sql"];
// Default: the 0003 stack, then the same suite again on top of 0004 (proves later migrations did not break Phase 2).
// PHASE2_MIGRATIONS overrides with a single explicit stack (used by the mutation runner).
const STACKS: [string, string[]][] = process.env.PHASE2_MIGRATIONS
  ? [["override", process.env.PHASE2_MIGRATIONS.split(",")]]
  : [
    ["0001-0003", BASE],
    ["0001-0004", [...BASE, "0004_fitness_nutrition.sql"]],
    ["0001-0005", [...BASE, "0004_fitness_nutrition.sql", "0005_body_vision.sql"]],
    ["0001-0006", [...BASE, "0004_fitness_nutrition.sql", "0005_body_vision.sql", "0006_academics_lifestyle.sql"]],
    ["0001-0007", [...BASE, "0004_fitness_nutrition.sql", "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql"]],
    ["0001-0008", [...BASE, "0004_fitness_nutrition.sql", "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql"]],
  ];

describe.each(STACKS)("Phase 2 on %s: habits, goals, XP", (_name, MIGRATIONS) => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const anon: Actor = { kind: "anon" };

  beforeAll(async () => {
    db = await createDb(MIGRATIONS);
  });
  afterAll(() => db.close());

  async function newUser(meta: unknown = { display_name: "T" }) {
    const id = await signUp(db, `u${n++}@example.com`, meta);
    return { id, actor: { kind: "user", id } as Actor };
  }
  async function newHabit(u: { id: string; actor: Actor }, title = "Read") {
    const r = await as<{ id: string }>(db, u.actor, "insert into habits (user_id, title) values ($1, $2) returning id", [u.id, title]);
    return r.rows[0].id;
  }
  async function newGoal(u: { id: string; actor: Actor }, title = "Goal") {
    const r = await as<{ id: string }>(db, u.actor, "insert into goals (user_id, title) values ($1, $2) returning id", [u.id, title]);
    return r.rows[0].id;
  }
  const rpc = async <T = Record<string, unknown>>(actor: Actor, fn: string, ...args: unknown[]) => {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    const r = await as<{ r: T }>(db, actor, `select public.${fn}(${ph}) as r`, args);
    return r.rows[0].r;
  };
  const totalXp = async (actor: Actor) => Number(await rpc<string | number>(actor, "get_total_xp"));
  const xpCount = async (id: string) =>
    Number((await as<{ c: string }>(db, admin, "select count(*)::text c from xp_events where user_id = $1", [id])).rows[0].c);

  describe("habit completion + XP", () => {
    it("awards the rule amount once; double-complete is idempotent", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ already_completed: false, xp_awarded: 10 });
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      expect(await totalXp(u.actor)).toBe(10);
      expect(await xpCount(u.id)).toBe(1);
    });

    it("complete/uncomplete 10x leaves net XP of exactly one award", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      for (let i = 0; i < 10; i++) {
        await rpc(u.actor, "complete_habit", h);
        await rpc(u.actor, "uncomplete_habit", h);
      }
      expect(await totalXp(u.actor)).toBe(0);
      await rpc(u.actor, "complete_habit", h);
      expect(await totalXp(u.actor)).toBe(10);
      expect(await xpCount(u.id)).toBe(1);
    });

    it("uncomplete only removes today's completion, never past days", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      await as(db, admin, "insert into habit_completions (habit_id, user_id, day) values ($1, $2, (now() at time zone 'UTC')::date - 3)", [h, u.id]);
      await rpc(u.actor, "complete_habit", h);
      await rpc(u.actor, "uncomplete_habit", h);
      const left = await as(db, u.actor, "select day from habit_completions where habit_id = $1", [h]);
      expect(left.rows).toHaveLength(1);
    });

    it("cannot complete an archived habit", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      await as(db, u.actor, "update habits set archived_at = now() where id = $1", [h]);
      await expect(rpc(u.actor, "complete_habit", h)).rejects.toThrow(/archived/);
    });
  });

  describe("goal completion + XP", () => {
    it("awards once, then reports already_completed", async () => {
      const u = await newUser();
      const g = await newGoal(u);
      expect(await rpc(u.actor, "complete_goal", g)).toMatchObject({ already_completed: false, xp_awarded: 50 });
      expect(await rpc(u.actor, "complete_goal", g)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      expect(await totalXp(u.actor)).toBe(50);
    });
    it("deleting a completed goal keeps the XP it earned", async () => {
      const u = await newUser();
      const g = await newGoal(u);
      await rpc(u.actor, "complete_goal", g);
      await as(db, u.actor, "delete from goals where id = $1", [g]);
      expect(await totalXp(u.actor)).toBe(50);
    });
  });

  describe("anti-farming caps", () => {
    it("create goal -> complete -> delete loop is bounded by the daily goal cap (100 XP)", async () => {
      const u = await newUser();
      for (let i = 0; i < 8; i++) {
        const g = await newGoal(u, `g${i}`);
        await rpc(u.actor, "complete_goal", g);
        await as(db, u.actor, "delete from goals where id = $1", [g]);
      }
      expect(await totalXp(u.actor)).toBe(100);
    });

    it("create habit -> complete -> archive loop is bounded by the daily habit cap (200 XP)", async () => {
      const u = await newUser();
      let last: unknown;
      for (let i = 0; i < 30; i++) {
        const h = await newHabit(u, `h${i}`);
        last = await rpc(u.actor, "complete_habit", h);
        await as(db, u.actor, "update habits set archived_at = now() where id = $1", [h]);
      }
      expect(await totalXp(u.actor)).toBe(200);
      // Past the cap the completion is still recorded, it just earns nothing.
      expect(last).toMatchObject({ already_completed: false, xp_awarded: 0 });
    });

    it("cap resets per user (one user hitting it does not affect another)", async () => {
      const a = await newUser();
      const b = await newUser();
      for (let i = 0; i < 4; i++) await rpc(a.actor, "complete_goal", await newGoal(a));
      const g = await newGoal(b);
      expect(await rpc(b.actor, "complete_goal", g)).toMatchObject({ xp_awarded: 50 });
    });

    it("limits active habits to 20 and active goals to 50", async () => {
      const u = await newUser();
      const ids: string[] = [];
      for (let i = 0; i < 20; i++) ids.push(await newHabit(u, `h${i}`));
      await expect(newHabit(u, "21st")).rejects.toThrow(/limit/i);
      await as(db, u.actor, "update habits set archived_at = now() where id = $1", [ids[0]]);
      const extra = await newHabit(u, "fits now");
      expect(extra).toBeTruthy();
      // Unarchiving past the cap is also blocked.
      await expect(as(db, u.actor, "update habits set archived_at = null where id = $1", [ids[0]])).rejects.toThrow(/limit/i);

      const g = await newUser();
      for (let i = 0; i < 50; i++) await newGoal(g, `g${i}`);
      await expect(newGoal(g, "51st")).rejects.toThrow(/limit/i);
    });
  });

  describe("authorization", () => {
    it("a user cannot complete/uncomplete another user's habit or goal by id", async () => {
      const alice = await newUser();
      const bob = await newUser();
      const h = await newHabit(alice);
      const g = await newGoal(alice);
      await expect(rpc(bob.actor, "complete_habit", h)).rejects.toThrow(/not found/);
      await expect(rpc(bob.actor, "uncomplete_habit", h)).rejects.toThrow(/not found/);
      await expect(rpc(bob.actor, "complete_goal", g)).rejects.toThrow(/not found/);
      expect(await totalXp(bob.actor)).toBe(0);
      expect(await totalXp(alice.actor)).toBe(0);
    });

    it("clients cannot bypass the RPCs with direct writes", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      const g = await newGoal(u);
      await expect(as(db, u.actor, "update goals set completed_at = now() where id = $1", [g])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "insert into goals (user_id, title, completed_at) values ($1, 'x', now())", [u.id])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "insert into habit_completions (habit_id, user_id, day) values ($1, $2, current_date)", [h, u.id])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "delete from habit_completions")).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "insert into xp_events (user_id, amount, source) values ($1, 5, 'habit')", [u.id])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "delete from habits where id = $1", [h])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "update habits set user_id = gen_random_uuid() where id = $1", [h])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "update goals set user_id = gen_random_uuid() where id = $1", [g])).rejects.toThrow(DENIED);
      await expect(as(db, u.actor, "update profiles set timezone = 'Mars/Base' where id = $1", [u.id])).rejects.toThrow(DENIED);
    });

    it("award_xp and helper functions are not callable by API roles", async () => {
      const u = await newUser();
      await expect(rpc(u.actor, "award_xp", u.id, "goal")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "award_xp", u.id, "goal")).rejects.toThrow(DENIED);
      await expect(rpc(u.actor, "user_today", u.id)).rejects.toThrow(DENIED);
    });

    it("anon cannot call any client RPC", async () => {
      const u = await newUser();
      const h = await newHabit(u);
      for (const [fn, arg] of [["complete_habit", h], ["uncomplete_habit", h], ["complete_goal", h], ["set_timezone", "UTC"]] as const) {
        await expect(rpc(anon, fn, arg)).rejects.toThrow(DENIED);
      }
      await expect(rpc(anon, "get_total_xp")).rejects.toThrow(DENIED);
    });

    it("tables are isolated per user", async () => {
      const alice = await newUser();
      const bob = await newUser();
      const h = await newHabit(alice);
      await rpc(alice.actor, "complete_habit", h);
      expect((await as(db, bob.actor, "select * from habits")).rows).toHaveLength(0);
      expect((await as(db, bob.actor, "select * from habit_completions")).rows).toHaveLength(0);
      await expect(
        as(db, bob.actor, "insert into habits (user_id, title) values ($1, 'x')", [alice.id]),
      ).rejects.toThrow(DENIED);
      const upd = await as(db, bob.actor, "update habits set title = 'pwned' where id = $1", [h]);
      expect(upd.affectedRows).toBe(0);
    });

    it("xp_rules are readable by users but not writable", async () => {
      const u = await newUser();
      const r = await as<{ source: string; amount: number }>(db, u.actor, "select source, amount from xp_rules order by source");
      expect(r.rows.filter((x) => x.source === "goal" || x.source === "habit")).toEqual([
        { source: "goal", amount: 50 },
        { source: "habit", amount: 10 },
      ]);
      await expect(as(db, u.actor, "update xp_rules set amount = 100000")).rejects.toThrow(DENIED);
      await expect(as(db, anon, "select * from xp_rules")).rejects.toThrow(DENIED);
    });
  });

  describe("server-side total", () => {
    it("get_total_xp is correct beyond PostgREST's 1000-row limit and per user", async () => {
      const u = await newUser();
      const other = await newUser();
      await as(db, admin, "insert into xp_events (user_id, amount, source) select $1, 1, 'seed' from generate_series(1, 1500)", [u.id]);
      await as(db, admin, "insert into xp_events (user_id, amount, source) values ($1, 7, 'seed')", [other.id]);
      expect(await totalXp(u.actor)).toBe(1500);
      expect(await totalXp(other.actor)).toBe(7);
    });
  });

  describe("timezone", () => {
    // At any instant at least one of these zones has a local date different from the UTC date, so
    // pick one that does; otherwise the tests below could pass by coincidence of the clock.
    async function zoneDifferingFromUtc() {
      const r = await as<{ ahead: boolean; behind: boolean }>(
        db, admin,
        `select (now() at time zone 'Pacific/Kiritimati')::date > (now() at time zone 'UTC')::date as ahead,
                (now() at time zone 'Pacific/Pago_Pago')::date < (now() at time zone 'UTC')::date as behind`);
      const { ahead, behind } = r.rows[0];
      expect(ahead || behind).toBe(true);
      return ahead ? ("Pacific/Kiritimati" as const) : ("Pacific/Pago_Pago" as const);
    }

    it("'today' comes from the user's stored timezone, not the client", async () => {
      const tz = await zoneDifferingFromUtc();
      const u = await newUser();
      await rpc(u.actor, "set_timezone", tz);
      const h = await newHabit(u);
      const res = await rpc<{ day: string }>(u.actor, "complete_habit", h);
      const expected = await as<{ d: string; utc: string }>(
        db, admin, `select to_char((now() at time zone '${tz}')::date, 'YYYY-MM-DD') d, to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD') utc`);
      expect(res.day).toBe(expected.rows[0].d);
      expect(res.day).not.toBe(expected.rows[0].utc);
    });
    it("rejects unknown timezones and unauthenticated callers", async () => {
      const u = await newUser();
      await expect(rpc(u.actor, "set_timezone", "Mars/Base")).rejects.toThrow(/unknown timezone/);
      await expect(rpc(u.actor, "set_timezone", "'; drop table habits;--")).rejects.toThrow(/unknown timezone/);
    });
    // A zone whose local midnight happened between 1h and 22h ago, so "local midnight - 30 min" is a
    // moment inside the last 24h that falls on the PREVIOUS local date. A calendar-day cap would miss it.
    async function zoneWithRecentMidnight() {
      const r = await as<{ name: string }>(
        db, admin,
        `select name from unnest(array['Pacific/Kiritimati','Pacific/Pago_Pago','Asia/Kolkata','America/New_York','Europe/London']) as name
         where (now() at time zone name) - date_trunc('day', now() at time zone name) between interval '1 hour' and interval '22 hours'
         limit 1`);
      expect(r.rows).toHaveLength(1);
      return r.rows[0].name;
    }

    it("changing timezone cannot reset the daily XP cap (rolling 24h window)", async () => {
      const tz = await zoneWithRecentMidnight();
      const u = await newUser();
      await as(db, admin,
        `insert into xp_events (user_id, amount, source, created_at)
         values ($1, 200, 'habit', (date_trunc('day', now() at time zone '${tz}') at time zone '${tz}') - interval '30 minutes')`, [u.id]);
      await rpc(u.actor, "set_timezone", tz);
      const h = await newHabit(u);
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ already_completed: false, xp_awarded: 0 });
    });

    it("XP older than 24 hours no longer counts toward the cap", async () => {
      const u = await newUser();
      await as(db, admin, "insert into xp_events (user_id, amount, source, created_at) values ($1, 200, 'habit', now() - interval '25 hours')", [u.id]);
      const h = await newHabit(u);
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ xp_awarded: 10 });
    });

    it("set_timezone is throttled to one change per 24h (same-zone calls are no-ops)", async () => {
      const u = await newUser();
      await rpc(u.actor, "set_timezone", "Asia/Kolkata");
      await rpc(u.actor, "set_timezone", "Asia/Kolkata"); // no-op, not throttled
      await expect(rpc(u.actor, "set_timezone", "Europe/London")).rejects.toThrow(/once every 24 hours/);
      const still = await as<{ timezone: string }>(db, u.actor, "select timezone from profiles");
      expect(still.rows[0].timezone).toBe("Asia/Kolkata");
      await as(db, admin, "update profiles set timezone_set_at = now() - interval '25 hours' where id = $1", [u.id]);
      await rpc(u.actor, "set_timezone", "Europe/London");
      const now = await as<{ timezone: string }>(db, u.actor, "select timezone from profiles");
      expect(now.rows[0].timezone).toBe("Europe/London");
    });

    it("timezone hopping buys a bounded extra completion at most, then is locked out", async () => {
      const tz = await zoneDifferingFromUtc();
      const u = await newUser();
      const h = await newHabit(u);
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ xp_awarded: 10 }); // as UTC
      await rpc(u.actor, "set_timezone", tz); // first change is allowed; "today" moves a day
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ already_completed: false }); // the one-time slip
      await expect(rpc(u.actor, "set_timezone", "UTC")).rejects.toThrow(/once every 24 hours/); // cannot hop back
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      expect(await totalXp(u.actor)).toBeLessThanOrEqual(20);
    });
  });

  it("every public table still has RLS enabled", async () => {
    const r = await as<{ relname: string; relrowsecurity: boolean }>(
      db, admin,
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.map((t) => t.relname)).toEqual(
      expect.arrayContaining(["habits", "habit_completions", "xp_rules", "profiles", "goals", "xp_events", "daily_steps"]));
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });
});
