import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp } from "./harness";

const DENIED = /row-level security|permission denied/i;

describe("baseline: 0001 only (documents the flaw 0002 fixes)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createDb(["0001_init.sql"]);
  });
  afterAll(() => db.close());

  it("a user can forge their own XP (the vulnerability)", async () => {
    const me = await signUp(db, "cheat@example.com", { display_name: "Cheat" });
    await as(db, { kind: "user", id: me }, "insert into xp_events (user_id, amount, source) values ($1, 999999, 'forged')", [me]);
    const r = await as<{ s: string }>(db, { kind: "user", id: me }, "select sum(amount)::text s from xp_events");
    expect(r.rows[0].s).toBe("999999");
  });
});

describe("0001-0008 (final schema)", () => {
  let db: PGlite;
  let alice: string;
  let bob: string;
  const A = () => ({ kind: "user", id: alice }) as const;
  const B = () => ({ kind: "user", id: bob }) as const;
  const admin = { kind: "admin" } as const;

  beforeAll(async () => {
    db = await createDb(["0001_init.sql", "0002_security_hardening.sql", "0003_habits_goals_xp.sql", "0004_fitness_nutrition.sql", "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql"]);
    alice = await signUp(db, "alice@example.com", { display_name: "Alice" });
    bob = await signUp(db, "bob@example.com", { display_name: "Bob" });
    // Seed Bob's data as admin (stands in for server-side awards / his own prior activity).
    await as(db, admin, "insert into goals (user_id, title) values ($1, 'Bob secret goal')", [bob]);
    await as(db, admin, "insert into xp_events (user_id, amount, source) values ($1, 50, 'seed')", [bob]);
    await as(db, admin, "insert into daily_steps (user_id, day, steps) values ($1, '2026-01-01', 4000)", [bob]);
  });
  afterAll(() => db.close());

  describe("signup trigger", () => {
    it("creates a profile from display_name metadata", async () => {
      const r = await as<{ display_name: string; daily_step_goal: number }>(db, A(), "select * from profiles");
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].display_name).toBe("Alice");
      expect(r.rows[0].daily_step_goal).toBe(8000);
    });
    it("falls back to 'Player' for missing, blank or null metadata", async () => {
      for (const [i, meta] of [{}, { display_name: "   " }, { display_name: null }, null].entries()) {
        const id = await signUp(db, `p${i}@example.com`, meta);
        const r = await as<{ display_name: string }>(db, { kind: "user", id }, "select display_name from profiles");
        expect(r.rows[0].display_name).toBe("Player");
      }
    });
    it("truncates overlong names instead of failing signup", async () => {
      const id = await signUp(db, "long@example.com", { display_name: "x".repeat(200) });
      const r = await as<{ display_name: string }>(db, { kind: "user", id }, "select display_name from profiles");
      expect(r.rows[0].display_name).toHaveLength(40);
    });
    it("cannot be called directly by API roles", async () => {
      await expect(as(db, A(), "select public.handle_new_user()")).rejects.toThrow(DENIED);
      await expect(as(db, { kind: "anon" }, "select public.handle_new_user()")).rejects.toThrow(DENIED);
    });
  });

  describe("user data isolation", () => {
    it("each user sees only their own rows in every table", async () => {
      expect((await as(db, A(), "select * from profiles")).rows).toHaveLength(1);
      expect((await as(db, A(), "select * from goals")).rows).toHaveLength(0);
      expect((await as(db, A(), "select * from xp_events")).rows).toHaveLength(0);
      expect((await as(db, A(), "select * from daily_steps")).rows).toHaveLength(0);
      expect((await as(db, B(), "select * from goals")).rows).toHaveLength(1);
      expect((await as(db, B(), "select * from xp_events")).rows).toHaveLength(1);
    });
    it("cannot read another user's profile by id", async () => {
      expect((await as(db, A(), "select * from profiles where id = $1", [bob])).rows).toHaveLength(0);
    });
    it("cannot insert rows owned by someone else", async () => {
      await expect(as(db, A(), "insert into goals (user_id, title) values ($1, 'x')", [bob])).rejects.toThrow(DENIED);
      await expect(
        as(db, A(), "insert into daily_steps (user_id, day, steps) values ($1, '2026-01-02', 1)", [bob]),
      ).rejects.toThrow(DENIED);
    });
    it("cannot update or delete another user's rows (silently 0 rows)", async () => {
      const u = await as(db, A(), "update goals set title = 'pwned' where user_id = $1", [bob]);
      expect(u.affectedRows).toBe(0);
      const d = await as(db, A(), "delete from goals where user_id = $1", [bob]);
      expect(d.affectedRows).toBe(0);
      // Step writes are function-only now: a direct update is refused, and the function only ever touches the caller's own row.
      await expect(as(db, A(), "update daily_steps set steps = 0 where user_id = $1", [bob])).rejects.toThrow(DENIED);
      await as(db, A(), "select public.log_steps_manual((now() at time zone 'UTC')::date, 1)");
      const bobSteps = await as<{ steps: number }>(db, admin, "select steps from daily_steps where user_id = $1 and day = '2026-01-01'", [bob]);
      expect(bobSteps.rows[0].steps).toBe(4000);
      const p = await as(db, A(), "update profiles set display_name = 'pwned' where id = $1", [bob]);
      expect(p.affectedRows).toBe(0);
      const still = await as<{ title: string }>(db, admin, "select title from goals where user_id = $1", [bob]);
      expect(still.rows[0].title).toBe("Bob secret goal");
    });
    it("cannot reassign own row to another user", async () => {
      await as(db, A(), "insert into goals (user_id, title) values ($1, 'mine')", [alice]);
      await expect(as(db, A(), "update goals set user_id = $1 where user_id = $2", [bob, alice])).rejects.toThrow(DENIED);
    });
    it("anon sees and writes nothing", async () => {
      await expect(as(db, { kind: "anon" }, "select * from goals")).rejects.toThrow(DENIED);
      await expect(as(db, { kind: "anon" }, "select * from profiles")).rejects.toThrow(DENIED);
      await expect(as(db, { kind: "anon" }, "insert into goals (user_id, title) values ($1,'x')", [alice])).rejects.toThrow(DENIED);
    });
  });

  describe("own-data operations the apps rely on", () => {
    it("user can upsert today's steps (the dashboard's Log steps button)", async () => {
      const log = (n: number) => as(db, A(), "select public.log_steps_manual((now() at time zone 'UTC')::date, $1)", [n]);
      await log(1000);
      await log(2500); // logging again replaces today's value
      const r = await as<{ steps: number; source: string }>(db, A(), "select steps, source from daily_steps where day = (now() at time zone 'UTC')::date");
      expect(r.rows).toEqual([{ steps: 2500, source: "manual" }]);
    });
    it("user can update step goal (the Set goal button)", async () => {
      await as(db, A(), "update profiles set daily_step_goal = 12000 where id = $1", [alice]);
      const r = await as<{ daily_step_goal: number }>(db, A(), "select daily_step_goal from profiles");
      expect(r.rows[0].daily_step_goal).toBe(12000);
    });
    it("dashboard queries return only own data", async () => {
      const goals = await as(db, A(), "select * from goals where user_id = $1 order by created_at desc", [alice]);
      expect(goals.rows).toHaveLength(1);
      const xp = await as(db, A(), "select amount from xp_events where user_id = $1", [alice]);
      expect(xp.rows).toHaveLength(0);
    });
  });

  describe("integrity", () => {
    it("clients cannot write XP (forging fixed)", async () => {
      await expect(
        as(db, A(), "insert into xp_events (user_id, amount, source) values ($1, 999999, 'forged')", [alice]),
      ).rejects.toThrow(DENIED);
    });
    it("clients cannot edit or delete XP", async () => {
      await expect(as(db, B(), "update xp_events set amount = 9999999")).rejects.toThrow(DENIED);
      await expect(as(db, B(), "delete from xp_events")).rejects.toThrow(DENIED);
    });
    it("clients cannot insert/delete profiles or edit id / created_at", async () => {
      await expect(as(db, A(), "delete from profiles where id = $1", [alice])).rejects.toThrow(DENIED);
      await expect(as(db, A(), "update profiles set created_at = now() where id = $1", [alice])).rejects.toThrow(DENIED);
      await expect(as(db, A(), "update profiles set id = gen_random_uuid() where id = $1", [alice])).rejects.toThrow(DENIED);
    });
    it("rejects invalid values", async () => {
      await expect(as(db, A(), "update profiles set daily_step_goal = 5 where id = $1", [alice])).rejects.toThrow(/check/i);
      const log = (n: number) => as(db, A(), "select public.log_steps_manual((now() at time zone 'UTC')::date, $1)", [n]);
      await expect(log(9999999)).rejects.toThrow(/check/i);
      await expect(log(-1)).rejects.toThrow(/check/i);
      // The source label cannot be chosen by the client any more: direct inserts are closed.
      await expect(
        as(db, A(), "insert into daily_steps (user_id, day, steps, source) values ($1, '2026-03-02', 1, 'health_connect')", [alice]),
      ).rejects.toThrow(DENIED);
      await expect(as(db, A(), "insert into goals (user_id, title) values ($1, '')", [alice])).rejects.toThrow(/check/i);
    });
    it("deleting a user cascades to all their data", async () => {
      const id = await signUp(db, "gone@example.com", { display_name: "Gone" });
      await as(db, admin, "insert into goals (user_id, title) values ($1, 'g')", [id]);
      await as(db, admin, "delete from auth.users where id = $1", [id]);
      for (const t of ["profiles", "goals"]) {
        const col = t === "profiles" ? "id" : "user_id";
        const r = await as(db, admin, `select 1 from ${t} where ${col} = $1`, [id]);
        expect(r.rows).toHaveLength(0);
      }
    });
  });

  describe("private photo storage", () => {
    it("bucket is private with size and mime limits", async () => {
      const r = await as<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
        db, admin, "select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'private-photos'");
      expect(r.rows[0].public).toBe(false);
      expect(Number(r.rows[0].file_size_limit)).toBe(10485760);
      expect(r.rows[0].allowed_mime_types).toContain("image/jpeg");
      expect(r.rows[0].allowed_mime_types).not.toContain("text/html");
    });
    it("user can write/read only inside their own folder", async () => {
      await as(db, A(), "insert into storage.objects (bucket_id, name) values ('private-photos', $1)", [`${alice}/front.jpg`]);
      await expect(
        as(db, A(), "insert into storage.objects (bucket_id, name) values ('private-photos', $1)", [`${bob}/front.jpg`]),
      ).rejects.toThrow(DENIED);
      await expect(
        as(db, A(), "insert into storage.objects (bucket_id, name) values ('private-photos', 'loose.jpg')"),
      ).rejects.toThrow(DENIED);
      await expect(
        as(db, A(), "insert into storage.objects (bucket_id, name) values ('other-bucket', $1)", [`${alice}/x.jpg`]),
      ).rejects.toThrow();
    });
    it("user cannot see, move or delete another user's photos", async () => {
      await as(db, B(), "insert into storage.objects (bucket_id, name) values ('private-photos', $1)", [`${bob}/side.jpg`]);
      const seen = await as<{ name: string }>(db, A(), "select name from storage.objects");
      expect(seen.rows.map((r) => r.name)).toEqual([`${alice}/front.jpg`]);
      expect((await as(db, A(), "delete from storage.objects where name = $1", [`${bob}/side.jpg`])).affectedRows).toBe(0);
      expect((await as(db, A(), "update storage.objects set name = $2 where name = $1", [`${bob}/side.jpg`, `${alice}/stolen.jpg`])).affectedRows).toBe(0);
    });
    it("anon cannot read photos", async () => {
      expect((await as(db, { kind: "anon" }, "select * from storage.objects")).rows).toHaveLength(0);
    });
  });

  it("every public table has RLS enabled", async () => {
    const r = await as<{ relname: string; relrowsecurity: boolean }>(
      db, admin,
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.length).toBeGreaterThanOrEqual(4);
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });
});
