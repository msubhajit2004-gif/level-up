import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

/**
 * Backend audit tests on the real migrations (0001-0008): duplicate/repeated requests, XP caps, ledger consistency,
 * account isolation, timezone boundaries and input validation.
 *
 * Limit of this harness: PGlite is one in-process connection, so "parallel" calls here are queued, not truly simultaneous.
 * These tests prove the rules hold for rapid repeated and duplicate requests; real multi-connection races are only
 * covered by the advisory lock in award_xp and the unique constraints (read in the migrations), and by test:live.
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
const DENIED = /row-level security|permission denied|not found|not authenticated/i;

describe("backend audit on 0001-0008", () => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const anon: Actor = { kind: "anon" };

  beforeAll(async () => {
    db = await createDb(ALL);
  }, 60_000);
  afterAll(() => db.close());

  type U = { id: string; actor: Actor };
  async function newUser(tz?: string): Promise<U> {
    const id = await signUp(db, `audit${n++}@example.com`, { display_name: "T" });
    const u: U = { id, actor: { kind: "user", id } };
    if (tz) await as(db, u.actor, "select public.set_timezone($1)", [tz]);
    return u;
  }
  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  const rpc = async <T = Record<string, unknown>>(actor: Actor, fn: string, ...args: unknown[]) => {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    return (await q<{ r: T }>(actor, `select public.${fn}(${ph}) as r`, args)).rows[0].r;
  };
  const totalXp = async (u: U) => Number((await rpc<string>(u.actor, "get_total_xp")));
  const ledgerSum = async (u: U) =>
    Number((await q<{ s: string }>(admin, "select coalesce(sum(amount),0)::int s from xp_events where user_id = $1", [u.id])).rows[0].s);
  const count = async (table: string, u: U) =>
    Number((await q<{ c: string }>(admin, `select count(*)::int c from ${table} where user_id = $1`, [u.id])).rows[0].c);
  async function habit(u: U, title = "Read"): Promise<string> {
    return (await q<{ id: string }>(u.actor, "insert into habits (user_id, title) values ($1, $2) returning id", [u.id, title])).rows[0].id;
  }
  async function goal(u: U, title = "Ship", target: string | null = null): Promise<string> {
    return (await q<{ id: string }>(u.actor, "insert into goals (user_id, title, target_date) values ($1, $2, $3) returning id", [u.id, title, target])).rows[0].id;
  }
  type Done = { already_completed: boolean; xp_awarded: number; day?: string };

  // ------------------------------------------------------------------ duplicates and repeats
  it("completing the same habit many times (sequential and back to back) awards XP once and stores one record", async () => {
    const u = await newUser();
    const h = await habit(u);
    const results = await Promise.all(Array.from({ length: 16 }, () => rpc<Done>(u.actor, "complete_habit", h)));
    expect(results.filter((r) => !r.already_completed)).toHaveLength(1);
    expect(results.filter((r) => r.already_completed)).toHaveLength(15);
    expect(results.reduce((a, r) => a + r.xp_awarded, 0)).toBe(10);
    expect(await count("habit_completions", u)).toBe(1);
    expect(await count("xp_events", u)).toBe(1);
    expect(await totalXp(u)).toBe(10);
  });

  it("complete / uncomplete cycles never farm XP", async () => {
    const u = await newUser();
    const h = await habit(u);
    for (let i = 0; i < 6; i++) {
      await rpc(u.actor, "complete_habit", h);
      await rpc(u.actor, "uncomplete_habit", h);
    }
    expect(await totalXp(u), "every uncomplete takes its XP back").toBe(0);
    await rpc(u.actor, "complete_habit", h);
    expect(await totalXp(u)).toBe(10);
    await rpc(u.actor, "uncomplete_habit", h);
    await rpc(u.actor, "uncomplete_habit", h); // repeating an uncomplete is harmless
    expect(await totalXp(u)).toBe(0);
    expect(await count("habit_completions", u)).toBe(0);
  });

  it("completing a goal repeatedly awards XP once and keeps the first completion time", async () => {
    const u = await newUser();
    const g = await goal(u);
    const results = await Promise.all(Array.from({ length: 8 }, () => rpc<Done>(u.actor, "complete_goal", g)));
    expect(results.filter((r) => !r.already_completed)).toHaveLength(1);
    expect(await totalXp(u)).toBe(50);
    const first = (await q<{ t: string }>(admin, "select completed_at::text t from goals where id = $1", [g])).rows[0].t;
    await rpc(u.actor, "complete_goal", g);
    const again = (await q<{ t: string }>(admin, "select completed_at::text t from goals where id = $1", [g])).rows[0].t;
    expect(again).toBe(first);
  });

  // ------------------------------------------------------------------ limits and the ledger
  it("the daily XP cap holds: 20 habits cannot exceed 200 XP and goals stop paying after 100", async () => {
    const u = await newUser();
    const hs = await Promise.all(Array.from({ length: 20 }, (_, i) => habit(u, `H${i}`)));
    for (const h of hs) await rpc(u.actor, "complete_habit", h);
    expect(await totalXp(u)).toBe(200);
    // the 21st active habit is refused by the active-habit limit
    await expect(habit(u, "one too many")).rejects.toThrow(/limit/i);

    const gs = await Promise.all([goal(u, "A"), goal(u, "B"), goal(u, "C")]);
    const r = [];
    for (const g of gs) r.push(await rpc<Done>(u.actor, "complete_goal", g));
    expect(r.map((x) => x.xp_awarded)).toEqual([50, 50, 0]);
    expect(await totalXp(u)).toBe(300);
    const third = (await q<{ c: string | null }>(admin, "select completed_at::text c from goals where id = $1", [gs[2]])).rows[0].c;
    expect(third, "a goal over the cap is still completed, it just pays nothing").not.toBeNull();
  });

  it("the XP shown always equals the ledger, and the ledger only holds rule amounts", async () => {
    const u = await newUser();
    const h = await habit(u);
    const g = await goal(u);
    await rpc(u.actor, "complete_habit", h);
    await rpc(u.actor, "complete_goal", g);
    expect(await totalXp(u)).toBe(await ledgerSum(u));
    const rows = (await q<{ source: string; amount: number }>(admin, "select source, amount from xp_events where user_id = $1", [u.id])).rows;
    const rules = (await q<{ source: string; amount: number }>(admin, "select source, amount from xp_rules")).rows;
    for (const r of rows) expect(rules.find((x) => x.source === r.source)?.amount).toBe(r.amount);
    // deleting a completed goal keeps the XP it earned (documented behaviour): total still equals the ledger
    await q(u.actor, "delete from goals where id = $1", [g]);
    expect(await totalXp(u)).toBe(await ledgerSum(u));
    expect(await totalXp(u)).toBe(60);
  });

  it("clients cannot write XP, rules, completions of other days, or a completion for someone else", async () => {
    const u = await newUser();
    const h = await habit(u);
    await expect(q(u.actor, "insert into xp_events (user_id, amount, source) values ($1, 999, 'habit')", [u.id])).rejects.toThrow(DENIED);
    await expect(q(u.actor, "update xp_rules set amount = 999")).rejects.toThrow(DENIED);
    await expect(q(u.actor, "insert into habit_completions (habit_id, user_id, day) values ($1, $2, current_date - 1)", [h, u.id])).rejects.toThrow(DENIED);
    expect(await totalXp(u)).toBe(0);
  });

  // ------------------------------------------------------------------ isolation
  it("one account can never read or change another account's habits, goals, completions or XP", async () => {
    const a = await newUser();
    const b = await newUser();
    const h = await habit(a);
    const g = await goal(a);
    await rpc(a.actor, "complete_habit", h);

    for (const table of ["habits", "goals", "habit_completions", "xp_events"]) {
      expect((await q(b.actor, `select * from ${table}`)).rows, `${table} must be empty for another user`).toHaveLength(0);
      expect((await q(anon, `select 1 from ${table} limit 1`).catch(() => ({ rows: [] }))).rows).toHaveLength(0);
    }
    await expect(rpc(b.actor, "complete_habit", h)).rejects.toThrow(DENIED);
    await expect(rpc(b.actor, "uncomplete_habit", h)).rejects.toThrow(DENIED);
    await expect(rpc(b.actor, "complete_goal", g)).rejects.toThrow(DENIED);
    expect((await q(b.actor, "update goals set title = 'hacked' where id = $1 returning id", [g])).rows).toHaveLength(0);
    // Habits cannot be deleted by clients at all (they are archived), so this is refused outright; zero rows would also be safe.
    const del = await q(b.actor, "delete from habits where id = $1 returning id", [h]).catch((e: Error) => e);
    if (del instanceof Error) expect(del.message).toMatch(DENIED);
    else expect(del.rows).toHaveLength(0);
    await expect(q(b.actor, "insert into habits (user_id, title) values ($1, 'x')", [a.id])).rejects.toThrow(DENIED);

    expect(await totalXp(a)).toBe(10);
    expect(await totalXp(b)).toBe(0);
    expect(await count("habits", a)).toBe(1);
    await expect(rpc(anon, "complete_habit", h)).rejects.toThrow(DENIED);
  });

  // ------------------------------------------------------------------ timezones and day boundaries
  it("a day is the user's local day: opposite timezones record different dates for the same instant", async () => {
    const east = await newUser("Pacific/Kiritimati"); // UTC+14
    const west = await newUser("Pacific/Pago_Pago"); // UTC-11
    const he = await habit(east);
    const hw = await habit(west);
    const re = await rpc<Done>(east.actor, "complete_habit", he);
    const rw = await rpc<Done>(west.actor, "complete_habit", hw);
    const local = async (tz: string) => (await q<{ d: string }>(admin, "select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') d", [tz])).rows[0].d;
    expect(re.day).toBe(await local("Pacific/Kiritimati"));
    expect(rw.day).toBe(await local("Pacific/Pago_Pago"));
    expect(re.day).not.toBe(rw.day);
    // the stored rows agree with what the RPC said
    const stored = (await q<{ d: string }>(admin, "select day::text d from habit_completions where habit_id = $1", [he])).rows[0].d;
    expect(stored).toBe(re.day);
  });

  it("the timezone cannot be hopped to reset a day, is validated, and is rate limited", async () => {
    const u = await newUser("Asia/Kolkata");
    await expect(q(u.actor, "select public.set_timezone('Mars/Olympus')")).rejects.toThrow(/unknown timezone/i);
    await expect(q(u.actor, "select public.set_timezone('America/New_York')")).rejects.toThrow(/once every 24 hours/i);
    await expect(q(u.actor, "select public.set_timezone('')")).rejects.toThrow(/unknown timezone/i);
    const tz = (await q<{ t: string }>(admin, "select timezone t from profiles where id = $1", [u.id])).rows[0].t;
    expect(tz).toBe("Asia/Kolkata");
    // setting the same zone again is a no-op, not an error
    await q(u.actor, "select public.set_timezone('Asia/Kolkata')");
  });

  it("only today can be completed or uncompleted: history cannot be rewritten", async () => {
    const u = await newUser();
    const h = await habit(u);
    await q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1, $2, current_date - 3)", [h, u.id]);
    await rpc(u.actor, "uncomplete_habit", h); // only removes today's (there is none)
    const kept = (await q(admin, "select 1 from habit_completions where habit_id = $1 and day = current_date - 3", [h])).rows;
    expect(kept, "a past completion is immutable").toHaveLength(1);
    await expect(q(u.actor, "delete from habit_completions where habit_id = $1", [h])).rejects.toThrow(DENIED);
  });

  // ------------------------------------------------------------------ input validation
  it("titles are validated by the database, not only by the app", async () => {
    const u = await newUser();
    await expect(habit(u, "")).rejects.toThrow(/check/i);
    await expect(habit(u, "x".repeat(81))).rejects.toThrow(/check/i);
    expect(await habit(u, "x".repeat(80))).toBeTruthy();
    await expect(goal(u, "")).rejects.toThrow(/check/i);
    await expect(goal(u, "y".repeat(121))).rejects.toThrow(/check/i);
    expect(await goal(u, "y".repeat(120))).toBeTruthy();
    await expect(q(u.actor, "update habits set title = '' where user_id = $1", [u.id])).rejects.toThrow(/check/i);
  });

  it("missing and unknown ids fail cleanly without touching anything", async () => {
    const u = await newUser();
    const ghost = "00000000-0000-0000-0000-000000000000";
    await expect(rpc(u.actor, "complete_habit", ghost)).rejects.toThrow(/not found/i);
    await expect(rpc(u.actor, "complete_goal", ghost)).rejects.toThrow(/not found/i);
    await expect(rpc(u.actor, "uncomplete_habit", ghost)).rejects.toThrow(/not found/i);
    await expect(rpc(u.actor, "complete_habit", null)).rejects.toThrow();
    expect(await totalXp(u)).toBe(0);
  });

  it("deleting an account removes its rows and leaves other accounts untouched", async () => {
    const a = await newUser();
    const b = await newUser();
    const ha = await habit(a);
    const hb = await habit(b);
    await rpc(a.actor, "complete_habit", ha);
    await rpc(b.actor, "complete_habit", hb);
    await q(admin, "delete from auth.users where id = $1", [a.id]);
    for (const t of ["habits", "habit_completions", "xp_events", "goals"]) expect(await count(t, a), t).toBe(0);
    expect(await totalXp(b)).toBe(10);
    expect(await count("habits", b)).toBe(1);
  });
});
