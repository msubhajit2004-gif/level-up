import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

/**
 * Integrity audit of Fitness, Nutrition, Body Vision, Academics, Lifestyle, Mind and Self-care on the real migrations.
 *   1. Structural guarantees read from the catalog (RLS, cascade, grants, function safety).
 *   2. Exact boundary validation for every client-writable input in each module.
 *   3. Cross-user references (a row may never point at another user's parent row).
 *   4. A per-table isolation sweep with real rows for user A and an attacker B.
 * Tests marked "KNOWN GAP" use it.fails: they pass while the gap exists and start failing once a migration closes it.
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
const REJECT = /check|constraint|violates|out of range|must|limit|invalid|unknown|too early|bmi|height|milestones|not found|permission denied|row-level security|cannot|can only|already|22\d\d\d/i;

describe("integrity audit on 0001-0008", () => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const anon: Actor = { kind: "anon" };

  beforeAll(async () => {
    db = await createDb(ALL);
    await as(db, admin, "insert into foods (fdc_id, description, kcal_100g, protein_100g, carbs_100g, fat_100g, source) values (1, 'Test food', 100, 10, 10, 10, 'test')");
  }, 60_000);
  afterAll(() => db.close());

  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  type U = { id: string; actor: Actor; today: string };
  async function newUser(): Promise<U> {
    const id = await signUp(db, `integ${n++}@example.com`, { display_name: "T" });
    const today = (await q<{ d: string }>(admin, "select to_char(public.user_today($1), 'YYYY-MM-DD') d", [id])).rows[0].d;
    return { id, actor: { kind: "user", id }, today };
  }
  const day = async (u: U, delta = 0) => (await q<{ d: string }>(admin, "select to_char(public.user_today($1) + $2::int, 'YYYY-MM-DD') d", [u.id, delta])).rows[0].d;
  const userTables = async () =>
    (await q<{ t: string }>(admin, `select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'
       and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'user_id' and not a.attisdropped) order by 1`)).rows.map((r) => r.t);

  // ================================================================== 1. structural guarantees
  describe("structure (read from the catalog)", () => {
    it("every user-owned table has RLS, a cascading owner FK, and only auth.uid()-scoped policies", async () => {
      const tables = await userTables();
      expect(tables.length).toBeGreaterThanOrEqual(30);
      const noRls = (await q<{ t: string }>(admin, "select relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity")).rows;
      expect(noRls, "no public table without RLS").toEqual([]);
      const noCascade = (await q<{ t: string }>(admin, `select t from unnest($1::text[]) t where not exists (select 1 from pg_constraint k where k.conrelid = ('public.' || t)::regclass and k.contype = 'f'
         and k.confrelid = 'auth.users'::regclass and pg_get_constraintdef(k.oid) like '%ON DELETE CASCADE%')`, [tables])).rows;
      expect(noCascade, "account deletion must reach every user table").toEqual([]);
      const loose = (await q<{ tablename: string; policyname: string }>(admin, `select tablename, policyname from pg_policies where schemaname = 'public' and tablename = any($1::text[])
         and coalesce(qual, '') not like '%auth.uid()%' and coalesce(with_check, '') not like '%auth.uid()%'`, [tables])).rows;
      expect(loose, "every policy on a user table is tied to auth.uid()").toEqual([]);
    });

    it("anonymous users have no table privileges and cannot execute any public function", async () => {
      expect((await q(admin, "select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'")).rows).toEqual([]);
      const fns = (await q<{ proname: string }>(admin, "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege('anon', p.oid, 'execute')")).rows;
      expect(fns).toEqual([]);
    });

    it("every SECURITY DEFINER function pins its search_path", async () => {
      const bad = (await q<{ proname: string }>(admin, `select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef
         and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).rows;
      expect(bad).toEqual([]);
    });

    it("server-derived tables cannot be written directly by clients (only through their validating functions)", async () => {
      const serverOnly = ["workouts", "daily_steps", "sleep_logs", "focus_sessions", "weight_logs", "body_goals", "body_milestones", "xp_events", "habit_completions", "challenge_claims", "user_achievements"];
      for (const t of serverOnly) {
        const w = (await q<{ p: string }>(admin, `select privilege_type p from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and table_name = $1 and privilege_type in ('INSERT','UPDATE')
          union select privilege_type from information_schema.role_column_grants where grantee = 'authenticated' and table_schema = 'public' and table_name = $1 and privilege_type in ('INSERT','UPDATE')`, [t])).rows;
        expect(w, `${t} must have no client INSERT/UPDATE`).toEqual([]);
      }
    });

    it("every unconstrained text/number column on a user table is server-written, never client-writable", async () => {
      const cols = (await q<{ t: string; col: string }>(admin, `select c.relname t, a.attname col from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attname not in ('id', 'user_id', 'created_at', 'updated_at')
        and a.atttypid in ('text'::regtype, 'int4'::regtype, 'int2'::regtype, 'int8'::regtype, 'numeric'::regtype)
        and exists (select 1 from pg_attribute u where u.attrelid = c.oid and u.attname = 'user_id' and not u.attisdropped)
        and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype in ('c', 'f', 'p', 'u') and pg_get_constraintdef(k.oid) like '%' || a.attname || '%')`)).rows;
      expect(cols.length, "sweep found the expected handful").toBeGreaterThan(0);
      for (const { t, col } of cols) {
        const w = (await q(admin, `select 1 from information_schema.role_column_grants where grantee = 'authenticated' and table_schema = 'public' and table_name = $1 and column_name = $2 and privilege_type in ('INSERT','UPDATE')`, [t, col])).rows;
        const tw = (await q(admin, `select 1 from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public' and table_name = $1 and privilege_type in ('INSERT','UPDATE')`, [t])).rows;
        expect(w.length + tw.length, `${t}.${col} is unconstrained, so a client must not be able to write it`).toBe(0);
      }
    });

    it("the row-limit and cap triggers exist for every client-writable collection", async () => {
      const limited = (await q<{ t: string }>(admin, "select distinct c.relname t from pg_trigger g join pg_class c on c.oid = g.tgrelid where not g.tgisinternal and (g.tgname like '%limit%' or g.tgname like '%cap')")).rows.map((r) => r.t);
      for (const t of ["habits", "goals", "meal_logs", "meal_photos", "body_photos", "water_logs", "mood_logs", "journal_entries", "dsa_problems", "placement_tasks", "job_applications", "subjects", "study_tasks", "routines", "routine_steps", "routine_checks", "care_items", "care_logs"]) {
        expect(limited, `${t} has a row limit`).toContain(t);
      }
    });

    it("daily-log dates are limited to the last 365 days and at most tomorrow", async () => {
      const u = await newUser();
      const ok = async (d: number) => q(u.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250)", [u.id, await day(u, d)]);
      await ok(1);
      await ok(-365);
      await expect(ok(2)).rejects.toThrow(/out of range/i);
      await expect(ok(-366)).rejects.toThrow(/out of range/i);
    });

    it.fails("KNOWN GAP: the authenticated role still holds TRUNCATE/REFERENCES/TRIGGER on four original tables", async () => {
      // PostgREST cannot issue TRUNCATE, so this is not reachable through the API today. It is a defence-in-depth gap: TRUNCATE
      // ignores RLS. Closing it needs a migration, so it is documented here rather than changed.
      const rows = (await q<{ table_name: string; privilege_type: string }>(admin, `select table_name, privilege_type from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public'
        and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')`)).rows;
      expect(rows).toEqual([]);
    });

    it("KNOWN GAP evidence: a signed-in role really can TRUNCATE xp_events at the SQL level, wiping other users' rows", async () => {
      const a = await newUser();
      const b = await newUser();
      await q(admin, "insert into xp_events (user_id, amount, source) values ($1, 10, 'habit')", [a.id]);
      const before = Number((await q<{ c: string }>(admin, "select count(*) c from xp_events where user_id = $1", [a.id])).rows[0].c);
      expect(before).toBe(1);
      let allowed = true;
      try {
        await q(b.actor, "truncate table xp_events");
      } catch {
        allowed = false;
      }
      const after = Number((await q<{ c: string }>(admin, "select count(*) c from xp_events where user_id = $1", [a.id])).rows[0].c);
      // This documents CURRENT behaviour. If a migration revokes TRUNCATE, `allowed` becomes false and this test should be updated.
      expect({ allowed, after }).toEqual({ allowed: true, after: 0 });
    });
  });

  // ================================================================== 2. validation boundaries per module
  type Case = { name: string; run: (u: U) => Promise<unknown>; valid: boolean };
  async function runCases(u: U, cases: Case[]) {
    for (const c of cases) {
      if (c.valid) await expect(c.run(u), `${c.name} should be accepted`).resolves.toBeDefined();
      else await expect(c.run(u), `${c.name} should be rejected`).rejects.toThrow(REJECT);
    }
  }
  const rpc = (u: U, sql: string, params: unknown[] = []) => q(u.actor, sql, params);

  it("Fitness: weight, measurements and workouts reject out-of-range values and dates, accept the exact limits", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const dOld = await day(u, -400);
    const dFuture = await day(u, 3);
    await runCases(u, [
      { name: "weight 20 kg", valid: true, run: (x) => rpc(x, "select public.log_weight($1::date, 20)", [d0]) },
      { name: "weight 500 kg", valid: true, run: (x) => rpc(x, "select public.log_weight($1::date, 500)", [d0]) },
      { name: "weight 19.9", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, 19.9)", [d0]) },
      { name: "weight 500.1", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, 500.1)", [d0]) },
      { name: "weight 0", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, 0)", [d0]) },
      { name: "weight negative", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, -70)", [d0]) },
      { name: "weight null", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, null)", [d0]) },
      { name: "weight on a future day", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, 70)", [dFuture]) },
      { name: "weight more than a year ago", valid: false, run: (x) => rpc(x, "select public.log_weight($1::date, 70)", [dOld]) },
      { name: "measurement 5 cm", valid: true, run: (x) => rpc(x, "select public.log_measurements($1::date, 5, null, null, null, null, null)", [d0]) },
      { name: "measurement 300 cm", valid: true, run: (x) => rpc(x, "select public.log_measurements($1::date, 300, null, null, null, null, null)", [d0]) },
      { name: "measurement 4.9", valid: false, run: (x) => rpc(x, "select public.log_measurements($1::date, 4.9, null, null, null, null, null)", [d0]) },
      { name: "measurement 300.1", valid: false, run: (x) => rpc(x, "select public.log_measurements($1::date, 300.1, null, null, null, null, null)", [d0]) },
      { name: "measurement with every field empty", valid: false, run: (x) => rpc(x, "select public.log_measurements($1::date, null, null, null, null, null, null)", [d0]) },
      { name: "workout 600 min", valid: true, run: (x) => rpc(x, "select public.log_workout('strength', 'Lift', 600)") },
      { name: "workout 0 min", valid: false, run: (x) => rpc(x, "select public.log_workout('strength', 'Lift', 0)") },
      { name: "workout 601 min", valid: false, run: (x) => rpc(x, "select public.log_workout('strength', 'Lift', 601)") },
      { name: "workout unknown kind", valid: false, run: (x) => rpc(x, "select public.log_workout('yoga', 'Lift', 30)") },
      { name: "workout empty title", valid: false, run: (x) => rpc(x, "select public.log_workout('cardio', '   ', 30)") },
      { name: "workout title over 80", valid: false, run: (x) => rpc(x, "select public.log_workout('cardio', $1, 30)", ["x".repeat(81)]) },
      { name: "workout notes over 500", valid: false, run: (x) => rpc(x, "select public.log_workout('cardio', 'ok', 30, $1)", ["n".repeat(501)]) },
      { name: "workout 31 days ago", valid: false, run: async (x) => rpc(x, "select public.log_workout('cardio', 'old', 30, null, $1::date)", [await day(x, -31)]) },
      { name: "workout tomorrow", valid: false, run: async (x) => rpc(x, "select public.log_workout('cardio', 'future', 30, null, $1::date)", [await day(x, 1)]) },
    ]);
    // the stored weight for the day is the LAST valid write (one row per day)
    const rows = (await q<{ w: string }>(admin, "select weight_kg w from weight_logs where user_id = $1", [u.id])).rows;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].w)).toBe(500);
  });

  it("Fitness: the 10-workouts-per-day limit holds for sequential requests", async () => {
    const u = await newUser();
    for (let i = 0; i < 10; i++) await rpc(u, "select public.log_workout('cardio', $1, 20)", [`w${i}`]);
    await expect(rpc(u, "select public.log_workout('cardio', 'eleven', 20)")).rejects.toThrow(/limit of 10/i);
  });

  it("Nutrition: grams, meal type, food and dates are validated, and clients cannot choose the nutrition numbers", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const ins = (x: U, extra: string, params: unknown[]) => q(x.actor, `insert into meal_logs (user_id, day, meal_type, food_id, grams${extra}) values ($1, $2, $3, $4, $5)`, [x.id, ...params]);
    await runCases(u, [
      { name: "5000 g", valid: true, run: (x) => ins(x, "", [d0, "lunch", 1, 5000]) },
      { name: "0.1 g", valid: true, run: (x) => ins(x, "", [d0, "lunch", 1, 0.1]) },
      { name: "0 g", valid: false, run: (x) => ins(x, "", [d0, "lunch", 1, 0]) },
      { name: "-5 g", valid: false, run: (x) => ins(x, "", [d0, "lunch", 1, -5]) },
      { name: "5000.1 g", valid: false, run: (x) => ins(x, "", [d0, "lunch", 1, 5000.1]) },
      { name: "unknown meal type", valid: false, run: (x) => ins(x, "", [d0, "brunch", 1, 100]) },
      { name: "unknown food", valid: false, run: (x) => ins(x, "", [d0, "lunch", 999999, 100]) },
      { name: "far-future day", valid: false, run: async (x) => ins(x, "", [await day(x, 5), "lunch", 1, 100]) },
      { name: "day over a year ago", valid: false, run: async (x) => ins(x, "", [await day(x, -400), "lunch", 1, 100]) },
      { name: "client-set kcal", valid: false, run: (x) => q(x.actor, "insert into meal_logs (user_id, day, meal_type, food_id, grams, kcal) values ($1,$2,'lunch',1,100,9999)", [x.id, d0]) },
      { name: "client update of kcal", valid: false, run: (x) => q(x.actor, "update meal_logs set kcal = 1 where user_id = $1", [x.id]) },
    ]);
    // the stored numbers come from the food, not from the client: 5000 g of a 100 kcal/100 g food = 5000 kcal
    const row = (await q<{ kcal: string; protein_g: string }>(admin, "select kcal, protein_g from meal_logs where user_id = $1 and grams = 5000", [u.id])).rows[0];
    expect(Number(row.kcal)).toBe(5000);
    expect(Number(row.protein_g)).toBe(500);
  });

  it("Nutrition: the 100-entries-per-day limit holds sequentially and the calorie goal is range-checked", async () => {
    const u = await newUser();
    const d0 = await day(u);
    await q(admin, "insert into meal_logs (user_id, day, meal_type, food_id, grams) select $1, $2::date, 'snack', 1, 10 from generate_series(1, 100)", [u.id, d0]);
    await expect(q(u.actor, "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1,$2,'snack',1,10)", [u.id, d0])).rejects.toThrow(/daily limit/i);
    await runCases(u, [
      { name: "goal 1200", valid: true, run: (x) => q(x.actor, "update profiles set daily_calorie_goal = 1200 where id = $1 returning id", [x.id]) },
      { name: "goal 0", valid: false, run: (x) => q(x.actor, "update profiles set daily_calorie_goal = 0 where id = $1", [x.id]) },
      { name: "goal 99999", valid: false, run: (x) => q(x.actor, "update profiles set daily_calorie_goal = 99999 where id = $1", [x.id]) },
    ]);
  });

  it("Body Vision: photo pose, path ownership, note length and per-day limit are enforced", async () => {
    const u = await newUser();
    const other = await newUser();
    const d0 = await day(u);
    const ins = (x: U, pose: string, path: string, note: string | null = null) =>
      q(x.actor, "insert into body_photos (user_id, day, pose, storage_path, note) values ($1,$2,$3,$4,$5)", [x.id, d0, pose, path, note]);
    await runCases(u, [
      { name: "front photo", valid: true, run: (x) => ins(x, "front", `${x.id}/body/a.jpg`) },
      { name: "unknown pose", valid: false, run: (x) => ins(x, "top", `${x.id}/body/b.jpg`) },
      { name: "path inside ANOTHER user's folder", valid: false, run: (x) => ins(x, "side", `${other.id}/body/c.jpg`) },
      { name: "path traversal", valid: false, run: (x) => ins(x, "side", `${x.id}/body/../../x.jpg`) },
      { name: "path outside /body/", valid: false, run: (x) => ins(x, "side", `${x.id}/meals/d.jpg`) },
      { name: "duplicate storage path", valid: false, run: (x) => ins(x, "back", `${x.id}/body/a.jpg`) },
      { name: "note 200 chars", valid: true, run: (x) => ins(x, "back", `${x.id}/body/e.jpg`, "n".repeat(200)) },
      { name: "note 201 chars", valid: false, run: (x) => ins(x, "back", `${x.id}/body/f.jpg`, "n".repeat(201)) },
    ]);
    await q(admin, "insert into body_photos (user_id, day, pose, storage_path) select $1::uuid, $2::date, 'front', $1::text || '/body/g' || g || '.jpg' from generate_series(1, 10) g", [u.id, d0]);
    await expect(ins(u, "side", `${u.id}/body/zzz.jpg`)).rejects.toThrow(/daily limit/i); // 2 valid + 10 = 12 rows today: the 13th is refused
  });

  it("Body Vision: goal bounds are enforced and a user can only have one active goal", async () => {
    const u = await newUser();
    await q(admin, "update profiles set height_cm = 175, birth_year = 1995 where id = $1", [u.id]);
    await q(u.actor, "select public.log_weight($1::date, 80)", [await day(u)]);
    await runCases(u, [
      { name: "target below the allowed minimum", valid: false, run: (x) => q(x.actor, "select public.set_body_goal(39, 1)") },
      { name: "target above the allowed maximum", valid: false, run: (x) => q(x.actor, "select public.set_body_goal(301, 1)") },
      { name: "step too small", valid: false, run: (x) => q(x.actor, "select public.set_body_goal(70, 0.4)") },
      { name: "step too large", valid: false, run: (x) => q(x.actor, "select public.set_body_goal(70, 5.1)") },
      { name: "target equals current weight", valid: false, run: (x) => q(x.actor, "select public.set_body_goal(80, 1)") },
      { name: "valid goal", valid: true, run: (x) => q(x.actor, "select public.set_body_goal(70, 1)") },
    ]);
    // setting another goal replaces (archives) the first: never two active
    await q(u.actor, "select public.set_body_goal(72, 1)");
    expect(Number((await q<{ c: string }>(admin, "select count(*) c from body_goals where user_id = $1 and archived_at is null", [u.id])).rows[0].c)).toBe(1);
    expect(Number((await q<{ c: string }>(admin, "select count(*) c from body_goals where user_id = $1", [u.id])).rows[0].c), "history is kept").toBe(2);
  });

  it("Academics: names, tasks, DSA problems, applications and focus sessions are validated", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const dsa = (x: U, over: Record<string, unknown> = {}) => {
      const r: { title: string; topic: string; difficulty: string; platform: string; status: string; minutes?: number; url?: string } = { title: "Two sum", topic: "arrays", difficulty: "easy", platform: "leetcode", status: "solved", ...over };
      return q(x.actor, "insert into dsa_problems (user_id, day, title, topic, difficulty, platform, status, minutes, url) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [x.id, d0, r.title, r.topic, r.difficulty, r.platform, r.status, r.minutes ?? null, r.url ?? null]);
    };
    await runCases(u, [
      { name: "subject 60 chars", valid: true, run: (x) => q(x.actor, "insert into subjects (user_id, name) values ($1, $2)", [x.id, "s".repeat(60)]) },
      { name: "subject 61 chars", valid: false, run: (x) => q(x.actor, "insert into subjects (user_id, name) values ($1, $2)", [x.id, "s".repeat(61)]) },
      { name: "subject empty", valid: false, run: (x) => q(x.actor, "insert into subjects (user_id, name) values ($1, '')", [x.id]) },
      { name: "task est 5 min", valid: true, run: (x) => q(x.actor, "insert into study_tasks (user_id, title, est_minutes) values ($1, 'read', 5)", [x.id]) },
      { name: "task est 4 min", valid: false, run: (x) => q(x.actor, "insert into study_tasks (user_id, title, est_minutes) values ($1, 'read', 4)", [x.id]) },
      { name: "task est 601 min", valid: false, run: (x) => q(x.actor, "insert into study_tasks (user_id, title, est_minutes) values ($1, 'read', 601)", [x.id]) },
      { name: "dsa valid", valid: true, run: (x) => dsa(x) },
      { name: "dsa unknown topic", valid: false, run: (x) => dsa(x, { topic: "magic" }) },
      { name: "dsa unknown difficulty", valid: false, run: (x) => dsa(x, { difficulty: "impossible" }) },
      { name: "dsa unknown status", valid: false, run: (x) => dsa(x, { status: "done" }) },
      { name: "dsa minutes 601", valid: false, run: (x) => dsa(x, { minutes: 601 }) },
      { name: "dsa javascript: URL", valid: false, run: (x) => dsa(x, { url: "javascript:alert(1)" }) },
      { name: "dsa https URL", valid: true, run: (x) => dsa(x, { url: "https://leetcode.com/problems/two-sum" }) },
      { name: "application unknown status", valid: false, run: (x) => q(x.actor, "insert into job_applications (user_id, company, role, status) values ($1,'Acme','Dev','hired')", [x.id]) },
      { name: "application valid", valid: true, run: (x) => q(x.actor, "insert into job_applications (user_id, company, role, status) values ($1,'Acme','Dev','applied')", [x.id]) },
      { name: "focus 4 minutes", valid: false, run: (x) => q(x.actor, "select public.start_focus_session(4)") },
      { name: "focus 121 minutes", valid: false, run: (x) => q(x.actor, "select public.start_focus_session(121)") },
      { name: "focus null minutes", valid: false, run: (x) => q(x.actor, "select public.start_focus_session(null)") },
      { name: "focus 120 minutes", valid: true, run: (x) => q(x.actor, "select public.start_focus_session(120)") },
      { name: "second focus session while one is running", valid: false, run: (x) => q(x.actor, "select public.start_focus_session(25)") },
    ]);
  });

  it("Academics: a focus session cannot be completed twice, by someone else, or credited more than planned", async () => {
    const u = await newUser();
    const other = await newUser();
    const s = (await q<{ r: { id: string } }>(u.actor, "select public.start_focus_session(25) r")).rows[0].r.id;
    await expect(q(u.actor, "select public.complete_focus_session($1)", [s]), "cannot be completed before the planned time has passed").rejects.toThrow(/too early/i);
    await q(admin, "update focus_sessions set started_at = now() - interval '30 minutes' where id = $1", [s]); // time passes
    await expect(q(other.actor, "select public.complete_focus_session($1)", [s])).rejects.toThrow(REJECT);
    const first = (await q<{ r: { credited_minutes: number; xp_awarded: number } }>(u.actor, "select public.complete_focus_session($1) r", [s])).rows[0].r;
    expect(first.credited_minutes).toBeLessThanOrEqual(25);
    // completing again is idempotent: it reports already_completed and pays nothing
    const again = (await q<{ r: { already_completed: boolean; xp_awarded: number } }>(u.actor, "select public.complete_focus_session($1) r", [s])).rows[0].r;
    expect(again).toMatchObject({ already_completed: true, xp_awarded: 0 });
    const stored = Number((await q<{ c: string }>(admin, "select credited_minutes c from focus_sessions where id = $1", [s])).rows[0].c);
    expect(stored).toBeLessThanOrEqual(25);
    expect(Number((await q<{ c: string }>(admin, "select count(*) c from xp_events where focus_session_id = $1", [s])).rows[0].c), "at most one XP row per session").toBeLessThanOrEqual(1);
  });

  it("Lifestyle: water, sleep and routines reject bad values", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const water = (x: U, ml: number) => q(x.actor, "insert into water_logs (user_id, day, ml) values ($1,$2,$3)", [x.id, d0, ml]);
    const sleep = (x: U, bedMs: number, wakeMs: number, quality: number | null = null) =>
      q(x.actor, "select public.log_sleep($1::timestamptz, $2::timestamptz, $3)", [new Date(bedMs).toISOString(), new Date(wakeMs).toISOString(), quality]);
    const now = Date.now();
    await runCases(u, [
      { name: "water 10 ml", valid: true, run: (x) => water(x, 10) },
      { name: "water 5000 ml", valid: true, run: (x) => water(x, 5000) },
      { name: "water 9 ml", valid: false, run: (x) => water(x, 9) },
      { name: "water 5001 ml", valid: false, run: (x) => water(x, 5001) },
      { name: "water -250 ml", valid: false, run: (x) => water(x, -250) },
      { name: "water goal 500", valid: true, run: (x) => q(x.actor, "update profiles set daily_water_goal_ml = 500 where id = $1", [x.id]) },
      { name: "water goal 499", valid: false, run: (x) => q(x.actor, "update profiles set daily_water_goal_ml = 499 where id = $1", [x.id]) },
      { name: "sleep 8h ending an hour ago", valid: true, run: (x) => sleep(x, now - 9 * 3600e3, now - 1 * 3600e3, 4) },
      { name: "sleep shorter than 15 min", valid: false, run: (x) => sleep(x, now - 3600e3, now - 3600e3 + 10 * 60e3) },
      { name: "sleep longer than 20 h", valid: false, run: (x) => sleep(x, now - 40 * 3600e3, now - 3600e3) },
      { name: "wake before bedtime", valid: false, run: (x) => sleep(x, now - 1 * 3600e3, now - 5 * 3600e3) },
      { name: "wake time in the future", valid: false, run: (x) => sleep(x, now, now + 8 * 3600e3) },
      { name: "sleep older than 30 days", valid: false, run: (x) => sleep(x, now - 40 * 86400e3, now - 40 * 86400e3 + 8 * 3600e3) },
      { name: "sleep quality 6", valid: false, run: (x) => sleep(x, now - 20 * 3600e3, now - 12 * 3600e3, 6) },
      { name: "routine 10 active max", valid: true, run: (x) => q(x.actor, "insert into routines (user_id, name, period) values ($1,'AM','morning')", [x.id]) },
      { name: "routine bad period", valid: false, run: (x) => q(x.actor, "insert into routines (user_id, name, period) values ($1,'AM','noon')", [x.id]) },
      { name: "routine empty name", valid: false, run: (x) => q(x.actor, "insert into routines (user_id, name, period) values ($1,'','morning')", [x.id]) },
    ]);
    const kept = Number((await q<{ c: string }>(admin, "select count(*) c from sleep_logs where user_id = $1", [u.id])).rows[0].c);
    expect(kept, "only the one valid night was stored").toBe(1);
  });

  it("Mind: mood, energy, note and journal limits are enforced", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const mood = (x: U, m: number, e: number | null = null, note: string | null = null) => q(x.actor, "insert into mood_logs (user_id, day, mood, energy, note) values ($1,$2,$3,$4,$5)", [x.id, d0, m, e, note]);
    const journal = (x: U, body: string, title: string | null = null) => q(x.actor, "insert into journal_entries (user_id, day, title, body) values ($1,$2,$3,$4)", [x.id, d0, title, body]);
    await runCases(u, [
      { name: "mood 1", valid: true, run: (x) => mood(x, 1) },
      { name: "mood 5 energy 5", valid: true, run: (x) => mood(x, 5, 5) },
      { name: "mood 0", valid: false, run: (x) => mood(x, 0) },
      { name: "mood 6", valid: false, run: (x) => mood(x, 6) },
      { name: "energy 0", valid: false, run: (x) => mood(x, 3, 0) },
      { name: "energy 6", valid: false, run: (x) => mood(x, 3, 6) },
      { name: "note 280", valid: true, run: (x) => mood(x, 3, null, "n".repeat(280)) },
      { name: "note 281", valid: false, run: (x) => mood(x, 3, null, "n".repeat(281)) },
      { name: "journal 10000", valid: true, run: (x) => journal(x, "j".repeat(10000)) },
      { name: "journal 10001", valid: false, run: (x) => journal(x, "j".repeat(10001)) },
      { name: "journal empty", valid: false, run: (x) => journal(x, "") },
      { name: "journal title 101", valid: false, run: (x) => journal(x, "ok", "t".repeat(101)) },
    ]);
    // limit of 10 mood check-ins per day: 3 are in already (1, 5, 3), fill to 10 and the 11th is refused
    for (let i = 0; i < 7; i++) await mood(u, 3);
    await expect(mood(u, 3)).rejects.toThrow(/daily limit/i);
  });

  it("Self-care: item bounds, categories, and one log per item per day", async () => {
    const u = await newUser();
    const d0 = await day(u);
    const item = (x: U, over: Record<string, unknown> = {}) => {
      const r = { title: "Moisturise", category: "skincare", every: 1, tod: "am", ...over };
      return q<{ id: string }>(x.actor, "insert into care_items (user_id, title, category, every_days, time_of_day) values ($1,$2,$3,$4,$5) returning id", [x.id, r.title, r.category, r.every, r.tod]);
    };
    await runCases(u, [
      { name: "every 90 days", valid: true, run: (x) => item(x, { every: 90 }) },
      { name: "every 0 days", valid: false, run: (x) => item(x, { every: 0 }) },
      { name: "every 91 days", valid: false, run: (x) => item(x, { every: 91 }) },
      { name: "unknown category", valid: false, run: (x) => item(x, { category: "makeup" }) },
      { name: "unknown time of day", valid: false, run: (x) => item(x, { tod: "noon" }) },
      { name: "empty title", valid: false, run: (x) => item(x, { title: "" }) },
    ]);
    const id = (await item(u)).rows[0].id;
    await q(u.actor, "insert into care_logs (user_id, item_id, day) values ($1,$2,$3)", [u.id, id, d0]);
    await expect(q(u.actor, "insert into care_logs (user_id, item_id, day) values ($1,$2,$3)", [u.id, id, d0])).rejects.toThrow(REJECT);
  });

  // ================================================================== 3. cross-user references
  it("a row can never reference another user's parent row (subject, task, routine step, care item)", async () => {
    const a = await newUser();
    const b = await newUser();
    const d0 = await day(b);
    const subj = (await q<{ id: string }>(a.actor, "insert into subjects (user_id, name) values ($1,'Math') returning id", [a.id])).rows[0].id;
    const task = (await q<{ id: string }>(a.actor, "insert into study_tasks (user_id, title) values ($1,'t') returning id", [a.id])).rows[0].id;
    const routine = (await q<{ id: string }>(a.actor, "insert into routines (user_id, name, period) values ($1,'r','morning') returning id", [a.id])).rows[0].id;
    const step = (await q<{ id: string }>(a.actor, "insert into routine_steps (user_id, routine_id, title, position) values ($1,$2,'s',0) returning id", [a.id, routine])).rows[0].id;
    const care = (await q<{ id: string }>(a.actor, "insert into care_items (user_id, title, category, every_days, time_of_day) values ($1,'c','skincare',1,'am') returning id", [a.id])).rows[0].id;

    await expect(q(b.actor, "insert into study_tasks (user_id, title, subject_id) values ($1,'x',$2)", [b.id, subj])).rejects.toThrow(REJECT);
    await expect(q(b.actor, "insert into routine_steps (user_id, routine_id, title, position) values ($1,$2,'x',0)", [b.id, routine])).rejects.toThrow(REJECT);
    await expect(q(b.actor, "insert into routine_checks (user_id, step_id, day) values ($1,$2,$3)", [b.id, step, d0])).rejects.toThrow(REJECT);
    await expect(q(b.actor, "insert into care_logs (user_id, item_id, day) values ($1,$2,$3)", [b.id, care, d0])).rejects.toThrow(REJECT);
    await expect(q(b.actor, "select public.start_focus_session(25, $1)", [subj])).rejects.toThrow(REJECT);
    await expect(q(b.actor, "select public.start_focus_session(25, null, $1)", [task])).rejects.toThrow(REJECT);
    expect(Number((await q<{ c: string }>(admin, "select count(*) c from focus_sessions where user_id = $1", [b.id])).rows[0].c), "the failed start left nothing behind").toBe(0);
  });

  // ================================================================== 4. isolation sweep
  it("with real rows in nearly every table for user A, user B and anonymous can read, change or delete none of them", async () => {
    const a = await newUser();
    const b = await newUser();
    const d0 = await day(a);
    const wake = new Date(Date.now() - 3600e3).toISOString();
    const bed = new Date(Date.now() - 9 * 3600e3).toISOString();
    const one = async (sql: string, params: unknown[] = []) => (await q<{ id: string }>(admin, sql, params)).rows[0]?.id;

    const habit = await one("insert into habits (user_id, title) values ($1,'h') returning id", [a.id]);
    await q(admin, "insert into habit_completions (habit_id, user_id, day) values ($1,$2,$3)", [habit, a.id, d0]);
    await q(admin, "insert into goals (user_id, title) values ($1,'g')", [a.id]);
    await q(admin, "insert into xp_events (user_id, amount, source) values ($1,10,'habit')", [a.id]);
    await q(admin, "insert into daily_steps (user_id, day, steps) values ($1,$2,500)", [a.id, d0]);
    await q(admin, "insert into weight_logs (user_id, day, weight_kg) values ($1,$2,70)", [a.id, d0]);
    await q(admin, "insert into body_measurements (user_id, day, waist_cm) values ($1,$2,80)", [a.id, d0]);
    await q(admin, "insert into workouts (user_id, day, kind, title, duration_min) values ($1,$2,'cardio','w',30)", [a.id, d0]);
    await q(admin, "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1,$2,'lunch',1,100)", [a.id, d0]);
    await q(admin, "insert into meal_photos (user_id, day, storage_path) values ($1,$2,$3)", [a.id, d0, `${a.id}/meals/m.jpg`]);
    await q(admin, "insert into body_photos (user_id, day, pose, storage_path) values ($1,$2,'front',$3)", [a.id, d0, `${a.id}/body/b.jpg`]);
    await q(admin, "update profiles set height_cm = 175, birth_year = 1995 where id = $1", [a.id]);
    await q(a.actor, "select public.log_weight($1::date, 80)", [d0]);
    await q(a.actor, "select public.set_body_goal(70, 1)");
    const subj = await one("insert into subjects (user_id, name) values ($1,'s') returning id", [a.id]);
    await q(admin, "insert into study_tasks (user_id, title, subject_id) values ($1,'t',$2)", [a.id, subj]);
    await q(admin, "insert into dsa_problems (user_id, day, title, topic, difficulty, platform, status) values ($1,$2,'p','arrays','easy','leetcode','solved')", [a.id, d0]);
    await q(admin, "insert into placement_tasks (user_id, category, title) values ($1,'dsa','pt')", [a.id]);
    await q(admin, "insert into job_applications (user_id, company, role, status) values ($1,'c','r','applied')", [a.id]);
    await q(admin, "insert into focus_sessions (user_id, planned_minutes) values ($1,25)", [a.id]);
    await q(admin, "insert into sleep_logs (user_id, day, slept_at, woke_at) values ($1,$2,$3,$4)", [a.id, d0, bed, wake]);
    await q(admin, "insert into water_logs (user_id, day, ml) values ($1,$2,250)", [a.id, d0]);
    const routine = await one("insert into routines (user_id, name, period) values ($1,'r','morning') returning id", [a.id]);
    const step = await one("insert into routine_steps (user_id, routine_id, title, position) values ($1,$2,'s',0) returning id", [a.id, routine]);
    await q(admin, "insert into routine_checks (user_id, step_id, day) values ($1,$2,$3)", [a.id, step, d0]);
    await q(admin, "insert into mood_logs (user_id, day, mood) values ($1,$2,4)", [a.id, d0]);
    await q(admin, "insert into journal_entries (user_id, day, body) values ($1,$2,'secret')", [a.id, d0]);
    const care = await one("insert into care_items (user_id, title, category, every_days, time_of_day) values ($1,'c','skincare',1,'am') returning id", [a.id]);
    await q(admin, "insert into care_logs (user_id, item_id, day) values ($1,$2,$3)", [a.id, care, d0]);
    await q(admin, "insert into body_milestones (goal_id, user_id, k, weight_kg) select id, user_id, 1, 79 from body_goals where user_id = $1 and archived_at is null", [a.id]);
    await q(admin, "insert into challenge_claims (user_id, challenge_key, week_start) select $1, key, date '2026-01-05' from challenges limit 1", [a.id]);
    await q(admin, "insert into user_achievements (user_id, key) select $1, key from achievements limit 1", [a.id]);

    const tables = await userTables();
    const covered: string[] = [];
    for (const t of tables) {
      const mine = Number((await q<{ c: string }>(admin, `select count(*) c from ${t} where user_id = $1`, [a.id])).rows[0].c);
      if (mine === 0) continue;
      covered.push(t);
      // B sees nothing
      expect(Number((await q<{ c: string }>(b.actor, `select count(*) c from ${t}`)).rows[0].c), `${t}: B must see no rows`).toBe(0);
      // B cannot update or delete A's rows (denied outright or zero rows affected)
      for (const stmt of [`update ${t} set user_id = user_id where user_id = $1`, `delete from ${t} where user_id = $1`]) {
        try {
          const r = await q(b.actor, stmt, [a.id]);
          expect(r.affectedRows ?? 0, `${t}: ${stmt.split(" ")[0]} by B`).toBe(0);
        } catch (e) {
          expect(String((e as Error).message)).toMatch(/permission denied|row-level security/i);
        }
      }
      // anonymous cannot even query
      await expect(q(anon, `select count(*) from ${t}`), `${t}: anonymous`).rejects.toThrow(/permission denied/i);
      // A's rows are all still there
      expect(Number((await q<{ c: string }>(admin, `select count(*) c from ${t} where user_id = $1`, [a.id])).rows[0].c), `${t}: A's rows untouched`).toBe(mine);
    }
    const missing = tables.filter((t) => !covered.includes(t));
    expect(covered.length, `covered ${covered.length} of ${tables.length} user tables; uncovered: ${missing.join(", ")}`).toBeGreaterThanOrEqual(tables.length - 1);
    expect(missing, "uncovered tables").toEqual([]);

    // B cannot plant rows in A's account either
    await expect(q(b.actor, "insert into mood_logs (user_id, day, mood) values ($1,$2,3)", [a.id, d0])).rejects.toThrow(/row-level security/i);
    await expect(q(b.actor, "insert into journal_entries (user_id, day, body) values ($1,$2,'x')", [a.id, d0])).rejects.toThrow(/row-level security/i);
    await expect(q(b.actor, "insert into water_logs (user_id, day, ml) values ($1,$2,250)", [a.id, d0])).rejects.toThrow(/row-level security/i);
  }, 60_000);
});
