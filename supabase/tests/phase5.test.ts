import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const FK = /foreign key|violates/i;
const BASE = [
  "0001_init.sql",
  "0002_security_hardening.sql",
  "0003_habits_goals_xp.sql",
  "0004_fitness_nutrition.sql",
  "0005_body_vision.sql",
];
// Default: the 0006 stack, then the same suite on top of 0007 (0007 closes direct writes to daily_steps: regression check).
// PHASE5_MIGRATIONS overrides with one explicit stack (used by the mutation runner).
const STACKS: [string, string[]][] = process.env.PHASE5_MIGRATIONS
  ? [["override", process.env.PHASE5_MIGRATIONS.split(",")]]
  : [
      ["0001-0006", [...BASE, "0006_academics_lifestyle.sql"]],
      ["0001-0007", [...BASE, "0006_academics_lifestyle.sql", "0007_health_steps.sql"]],
      ["0001-0008", [...BASE, "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql"]],
    ];

describe.each(STACKS)("Phase 5 on %s: academics, lifestyle, mind, self-care", (_name, MIGRATIONS) => {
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
    const id = await signUp(db, `p5u${n++}@example.com`, { display_name: "T" });
    return { id, actor: { kind: "user", id } };
  }
  const dayOf = async (offset = 0) =>
    (await q<{ d: string }>(admin, "select to_char((now() at time zone 'UTC')::date + $1::int, 'YYYY-MM-DD') d", [offset])).rows[0].d;
  const totalXp = async (u: U) => Number((await q<{ r: string }>(u.actor, "select public.get_total_xp() r")).rows[0].r);
  const count = async (u: U, table: string) => Number((await q<{ c: string }>(u.actor, `select count(*)::text c from ${table}`)).rows[0].c);

  const mkSubject = async (u: U, name = "Maths") =>
    (await q<{ id: string }>(u.actor, "insert into subjects (user_id, name) values ($1, $2) returning id", [u.id, name])).rows[0].id;
  const mkTask = async (u: U, subject: string | null = null, title = "Read ch.1") =>
    (await q<{ id: string }>(u.actor, "insert into study_tasks (user_id, subject_id, title) values ($1, $2, $3) returning id", [u.id, subject, title])).rows[0].id;
  const mkRoutine = async (u: U) =>
    (await q<{ id: string }>(u.actor, "insert into routines (user_id, name, period) values ($1, 'Morning', 'morning') returning id", [u.id])).rows[0].id;
  const mkStep = async (u: U, routine: string, title = "Stretch") =>
    (await q<{ id: string }>(u.actor, "insert into routine_steps (user_id, routine_id, title) values ($1, $2, $3) returning id", [u.id, routine, title])).rows[0].id;
  const mkCare = async (u: U, title = "Cleanser") =>
    (await q<{ id: string }>(u.actor, "insert into care_items (user_id, category, title) values ($1, 'skincare', $2) returning id", [u.id, title])).rows[0].id;

  /** Pretend a session started `minutesAgo` minutes ago (admin edit; there is deliberately no touch trigger on started_at). */
  const backdate = (id: string, minutesAgo: number) =>
    q(admin, "update focus_sessions set started_at = now() - make_interval(secs => ($2::numeric * 60)::float8) where id = $1", [id, minutesAgo]);
  const startSession = async (u: U, mins = 25) => (await rpc<{ id: string }>(u.actor, "start_focus_session", mins)).id;

  describe("cross-user references are impossible (composite foreign keys)", () => {
    it("a task cannot point at someone else's subject", async () => {
      const alice = await newUser();
      const bob = await newUser();
      const bobSubject = await mkSubject(bob);
      await expect(mkTask(alice, bobSubject)).rejects.toThrow(FK);
      const own = await mkSubject(alice);
      const t = await mkTask(alice, own);
      await expect(q(alice.actor, "update study_tasks set subject_id = $2 where id = $1", [t, bobSubject])).rejects.toThrow(FK);
    });

    it("a focus session cannot point at someone else's subject or task", async () => {
      const alice = await newUser();
      const bob = await newUser();
      const bobSubject = await mkSubject(bob);
      const bobTask = await mkTask(bob);
      await expect(rpc(alice.actor, "start_focus_session", 25, bobSubject, null)).rejects.toThrow(FK);
      await expect(rpc(alice.actor, "start_focus_session", 25, null, bobTask)).rejects.toThrow(FK);
      expect(await count(alice, "focus_sessions")).toBe(0); // a failed start leaves nothing behind
      const own = await mkTask(alice, await mkSubject(alice));
      expect(await rpc(alice.actor, "start_focus_session", 25, null, own)).toBeTruthy();
    });

    it("routine steps, checks and care logs cannot reference another user's parent", async () => {
      const alice = await newUser();
      const bob = await newUser();
      const bobRoutine = await mkRoutine(bob);
      const bobStep = await mkStep(bob, bobRoutine);
      const bobCare = await mkCare(bob);
      await expect(mkStep(alice, bobRoutine)).rejects.toThrow(FK);
      const today = await dayOf();
      await expect(q(alice.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [alice.id, bobStep, today])).rejects.toThrow(FK);
      await expect(q(alice.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [alice.id, bobCare, today])).rejects.toThrow(FK);
      // ... and the same thing for her own parents works.
      const step = await mkStep(alice, await mkRoutine(alice));
      await q(alice.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [alice.id, step, today]);
      await q(alice.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [alice.id, await mkCare(alice), today]);
    });

    it("deleting a task keeps the focus session (task link cleared); deleting a routine removes its steps and checks", async () => {
      const u = await newUser();
      const task = await mkTask(u);
      const sid = (await rpc<{ id: string }>(u.actor, "start_focus_session", 25, null, task)).id;
      await q(u.actor, "delete from study_tasks where id = $1", [task]);
      const s = await q<{ task_id: string | null; user_id: string }>(u.actor, "select task_id, user_id from focus_sessions where id = $1", [sid]);
      expect(s.rows[0].task_id).toBeNull();
      expect(s.rows[0].user_id).toBe(u.id);

      const routine = await mkRoutine(u);
      const step = await mkStep(u, routine);
      await q(u.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [u.id, step, await dayOf()]);
      await q(u.actor, "delete from routines where id = $1", [routine]);
      expect(await count(u, "routine_steps")).toBe(0);
      expect(await count(u, "routine_checks")).toBe(0);
    });
  });

  describe("focus sessions (server-timed Pomodoro)", () => {
    it("completing early is rejected and earns nothing; waiting the planned time earns flat XP once", async () => {
      const u = await newUser();
      const id = await startSession(u, 25);
      await expect(rpc(u.actor, "complete_focus_session", id)).rejects.toThrow(/too early/);
      expect(await totalXp(u)).toBe(0);
      await backdate(id, 26);
      expect(await rpc(u.actor, "complete_focus_session", id)).toMatchObject({ already_completed: false, xp_awarded: 10, credited_minutes: 25, late: false });
      expect(await totalXp(u)).toBe(10);
    });

    it("completing twice is idempotent", async () => {
      const u = await newUser();
      const id = await startSession(u);
      await backdate(id, 26);
      await rpc(u.actor, "complete_focus_session", id);
      expect(await rpc(u.actor, "complete_focus_session", id)).toMatchObject({ already_completed: true, xp_awarded: 0 });
      expect(await totalXp(u)).toBe(10);
    });

    it("95% of the planned time is enough; 94% is not", async () => {
      const u = await newUser();
      const a = await startSession(u, 20);
      await backdate(a, 18.9); // 94.5%
      await expect(rpc(u.actor, "complete_focus_session", a)).rejects.toThrow(/too early/);
      await backdate(a, 19.2); // 96%
      expect(await rpc(u.actor, "complete_focus_session", a)).toMatchObject({ xp_awarded: 10 });
    });

    it("short sessions are recorded but earn no XP; late completions credit minutes but earn no XP", async () => {
      const u = await newUser();
      const short = await startSession(u, 10);
      await backdate(short, 11);
      expect(await rpc(u.actor, "complete_focus_session", short)).toMatchObject({ xp_awarded: 0, credited_minutes: 10 });
      const late = await startSession(u, 25);
      await backdate(late, 25 + 11);
      expect(await rpc(u.actor, "complete_focus_session", late)).toMatchObject({ xp_awarded: 0, credited_minutes: 25, late: true });
      expect(await totalXp(u)).toBe(0);
    });

    it("only one session can be in progress; a forgotten one is ended automatically", async () => {
      const u = await newUser();
      const first = await startSession(u, 25);
      await expect(rpc(u.actor, "start_focus_session", 25)).rejects.toThrow(/already have/);
      await backdate(first, 25 + 11); // stale: past planned time + 10 minute grace
      const second = await startSession(u, 25);
      expect(second).not.toBe(first);
      const old = await q<{ abandoned_at: string | null }>(u.actor, "select abandoned_at from focus_sessions where id = $1", [first]);
      expect(old.rows[0].abandoned_at).not.toBeNull();
      await expect(rpc(u.actor, "complete_focus_session", first)).rejects.toThrow(/abandoned/);
    });

    it("the database itself refuses a second active session", async () => {
      const u = await newUser();
      await startSession(u);
      await expect(
        q(admin, "insert into focus_sessions (user_id, planned_minutes) values ($1, 25)", [u.id]),
      ).rejects.toThrow(/unique|duplicate/i);
    });

    it("abandoning is idempotent, blocks completion, and frees you to start again", async () => {
      const u = await newUser();
      const id = await startSession(u);
      await rpc(u.actor, "abandon_focus_session", id);
      await rpc(u.actor, "abandon_focus_session", id);
      await expect(rpc(u.actor, "complete_focus_session", id)).rejects.toThrow(/abandoned/);
      await startSession(u);
    });

    it("validates the planned length", async () => {
      const u = await newUser();
      for (const bad of [0, 4, 121, -5]) await expect(rpc(u.actor, "start_focus_session", bad), String(bad)).rejects.toThrow(/between 5 and 120/);
    });

    it("another user can neither complete nor abandon my session", async () => {
      const a = await newUser();
      const b = await newUser();
      const id = await startSession(a);
      await backdate(id, 26);
      await expect(rpc(b.actor, "complete_focus_session", id)).rejects.toThrow(/not found/);
      await expect(rpc(b.actor, "abandon_focus_session", id)).rejects.toThrow(/not found/);
      expect(await totalXp(b)).toBe(0);
      expect(await rpc(a.actor, "complete_focus_session", id)).toMatchObject({ xp_awarded: 10 });
    });

    it("study XP is capped at 100 per rolling 24h; deleting a session removes its XP", async () => {
      const u = await newUser();
      let last: { xp_awarded: number } | undefined;
      const ids: string[] = [];
      for (let i = 0; i < 12; i++) {
        const id = await startSession(u, 25);
        await backdate(id, 26);
        last = await rpc(u.actor, "complete_focus_session", id);
        ids.push(id);
      }
      expect(await totalXp(u)).toBe(100);
      expect(last?.xp_awarded).toBe(0);
      await q(u.actor, "delete from focus_sessions where id = $1", [ids[0]]);
      expect(await totalXp(u)).toBe(90);
    });

    it("focus minutes aggregate by local day and ignore unfinished/abandoned sessions", async () => {
      const u = await newUser();
      for (const m of [25, 30]) {
        const id = await startSession(u, m);
        await backdate(id, m + 1);
        await rpc(u.actor, "complete_focus_session", id);
      }
      await rpc(u.actor, "abandon_focus_session", await startSession(u, 25));
      const rows = (await q<{ day: string; minutes: string }>(u.actor, "select to_char(day, 'YYYY-MM-DD') as day, minutes::text from public.focus_minutes_by_day(7)")).rows;
      expect(rows).toEqual([{ day: await dayOf(), minutes: "55" }]);
    });

    it("clients cannot write sessions directly; anon cannot call the RPCs", async () => {
      const u = await newUser();
      const id = await startSession(u);
      await expect(q(u.actor, "insert into focus_sessions (user_id, planned_minutes) values ($1, 25)", [u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update focus_sessions set started_at = now() - interval '2 hours' where id = $1", [id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update focus_sessions set completed_at = now() where id = $1", [id])).rejects.toThrow(DENIED);
      await expect(rpc(anon, "start_focus_session", 25)).rejects.toThrow(DENIED);
      await expect(rpc(anon, "complete_focus_session", id)).rejects.toThrow(DENIED);
      await expect(q(u.actor, "insert into xp_events (user_id, amount, source) values ($1, 10, 'study')", [u.id])).rejects.toThrow(DENIED);
    });

    it("award_xp is still not callable by API roles and exists in exactly one signature", async () => {
      const u = await newUser();
      await expect(rpc(u.actor, "award_xp", u.id, "study")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "award_xp", u.id, "study")).rejects.toThrow(DENIED);
      const sigs = await q<{ args: string }>(admin, "select pg_get_function_identity_arguments(oid) args from pg_proc where proname = 'award_xp' and pronamespace = 'public'::regnamespace");
      expect(sigs.rows).toHaveLength(1);
    });

    it("earlier XP sources still work after award_xp was replaced again", async () => {
      const u = await newUser();
      const h = (await q<{ id: string }>(u.actor, "insert into habits (user_id, title) values ($1, 'Read') returning id", [u.id])).rows[0].id;
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ xp_awarded: 10 });
      expect(await rpc(u.actor, "log_workout", "strength", "Legs", 40)).toMatchObject({ xp_awarded: 20 });
      expect(await totalXp(u)).toBe(30);
    });
  });

  describe("planner, DSA, placement", () => {
    it("planner: subject and task CRUD within limits; created_at / user_id are not editable", async () => {
      const u = await newUser();
      const subject = await mkSubject(u);
      const t = await mkTask(u, subject);
      await q(u.actor, "update study_tasks set done_at = now(), title = 'Done', est_minutes = 30 where id = $1", [t]);
      await expect(q(u.actor, "update study_tasks set user_id = gen_random_uuid() where id = $1", [t])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update study_tasks set created_at = now() where id = $1", [t])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "insert into study_tasks (user_id, title, est_minutes) values ($1, 'x', 2)", [u.id])).rejects.toThrow(/check/i);
      await expect(q(u.actor, "delete from subjects where id = $1", [subject])).rejects.toThrow(DENIED); // archive only
      await q(u.actor, "update subjects set archived_at = now() where id = $1", [subject]);
    });

    it("limits 30 active subjects", async () => {
      const u = await newUser();
      for (let i = 0; i < 30; i++) await mkSubject(u, `s${i}`);
      await expect(mkSubject(u, "31st")).rejects.toThrow(/limit/);
    });

    it("DSA: valid rows, rejects javascript: links and unknown values, caps entries per day", async () => {
      const u = await newUser();
      const today = await dayOf();
      const ins = (extra: Record<string, unknown> = {}) => {
        const r = { title: "Two Sum", platform: "leetcode", url: "https://leetcode.com/problems/two-sum", difficulty: "easy", topic: "arrays", status: "solved", ...extra };
        return q(u.actor, "insert into dsa_problems (user_id, title, platform, url, difficulty, topic, status, day) values ($1,$2,$3,$4,$5,$6,$7,$8)",
          [u.id, r.title, r.platform, r.url, r.difficulty, r.topic, r.status, today]);
      };
      await ins();
      await ins({ url: null });
      await expect(ins({ url: "javascript:alert(1)" })).rejects.toThrow(/check/i);
      await expect(ins({ url: "https://x.com/a b" })).rejects.toThrow(/check/i);
      await expect(ins({ platform: "myspace" })).rejects.toThrow(/check/i);
      await expect(ins({ difficulty: "impossible" })).rejects.toThrow(/check/i);
      await expect(ins({ topic: "magic" })).rejects.toThrow(/check/i);
      for (let i = 0; i < 48; i++) await ins({ title: `p${i}` });
      await expect(ins({ title: "over" })).rejects.toThrow(/daily limit/);
    });

    it("dsa_summary counts beyond the 1000-row API limit, per user", async () => {
      const u = await newUser();
      const other = await newUser();
      await q(admin,
        `insert into dsa_problems (user_id, title, platform, difficulty, topic, status, day)
         select $1, 'p' || g, 'leetcode', case when g % 3 = 0 then 'hard' when g % 3 = 1 then 'easy' else 'medium' end,
                case when g % 2 = 0 then 'dp' else 'graphs' end, 'solved', (now() at time zone 'UTC')::date - (g % 100)
         from generate_series(1, 1200) g`, [u.id]);
      await q(admin, "insert into dsa_problems (user_id, title, platform, difficulty, topic, day) values ($1, 'x', 'other', 'easy', 'bit', (now() at time zone 'UTC')::date)", [other.id]);
      const rows = (await q<{ n: string }>(u.actor, "select n::text from public.dsa_summary()")).rows;
      expect(rows.reduce((a, r) => a + Number(r.n), 0)).toBe(1200);
      const o = (await q<{ n: string }>(other.actor, "select n::text from public.dsa_summary()")).rows;
      expect(o.reduce((a, r) => a + Number(r.n), 0)).toBe(1);
    });

    it("placement: the suggested checklist is safe to add twice; applications validate status", async () => {
      const u = await newUser();
      const add = () => q(u.actor, "insert into placement_tasks (user_id, category, title) values ($1, 'resume', 'Update resume') on conflict (user_id, category, title) do nothing", [u.id]);
      await add();
      await add();
      expect(await count(u, "placement_tasks")).toBe(1);
      await expect(q(u.actor, "insert into placement_tasks (user_id, category, title) values ($1, 'resume', 'Update resume')", [u.id])).rejects.toThrow(/unique|duplicate/i);
      await q(u.actor, "insert into job_applications (user_id, company, role, status) values ($1, 'Acme', 'SDE', 'applied')", [u.id]);
      await expect(q(u.actor, "insert into job_applications (user_id, company, role, status) values ($1, 'Acme', 'SDE', 'hired')", [u.id])).rejects.toThrow(/check/i);
      await q(u.actor, "update job_applications set status = 'interview', next_step_on = current_date + 3");
    });
  });

  describe("lifestyle", () => {
    it("sleep: the day comes from the wake-up time in your timezone; same day replaces; bounds enforced", async () => {
      const u = await newUser();
      await q(admin, "update profiles set timezone = 'Asia/Kolkata' where id = $1", [u.id]);
      // woke 2 hours ago, slept 8 hours before that
      await q(u.actor, "select public.log_sleep(now() - interval '10 hours', now() - interval '2 hours', 4)");
      const expected = (await q<{ d: string }>(admin, "select to_char(((now() - interval '2 hours') at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') d")).rows[0].d;
      const row = (await q<{ day: string; duration_min: number; quality: number }>(u.actor, "select to_char(day, 'YYYY-MM-DD') as day, duration_min, quality from sleep_logs")).rows[0];
      expect(row).toMatchObject({ day: expected, duration_min: 480, quality: 4 });
      await q(u.actor, "select public.log_sleep(now() - interval '9 hours', now() - interval '2 hours', 5)");
      expect(await count(u, "sleep_logs")).toBe(1);
      expect((await q<{ duration_min: number }>(u.actor, "select duration_min from sleep_logs")).rows[0].duration_min).toBe(420);
    });

    it("sleep rejects impossible, future and very old entries and bad quality", async () => {
      const u = await newUser();
      const sleep = (slept: string, woke: string, quality: number | null = null) =>
        q(u.actor, `select public.log_sleep(${slept}, ${woke}, $1)`, [quality]);
      await expect(sleep("now() - interval '2 hours'", "now() - interval '3 hours'")).rejects.toThrow(/after bedtime/);
      await expect(sleep("now() - interval '3 hours'", "now() - interval '2 hours 50 minutes'")).rejects.toThrow(/between 15 minutes and 20 hours/);
      await expect(sleep("now() - interval '30 hours'", "now() - interval '5 hours'")).rejects.toThrow(/between 15 minutes and 20 hours/);
      await expect(sleep("now() + interval '1 hour'", "now() + interval '9 hours'")).rejects.toThrow(/future/);
      await expect(sleep("now() - interval '40 days'", "now() - interval '39 days 16 hours'")).rejects.toThrow(/last 30 days/);
      await expect(sleep("now() - interval '10 hours'", "now() - interval '2 hours'", 6)).rejects.toThrow(/quality/);
      await expect(q(u.actor, "insert into sleep_logs (user_id, day, slept_at, woke_at) values ($1, current_date, now() - interval '9 hours', now())", [u.id])).rejects.toThrow(DENIED);
      await expect(rpc(anon, "log_sleep", new Date().toISOString(), new Date().toISOString(), null)).rejects.toThrow(DENIED);
    });

    it("water: day range and per-day limit; goal bounds; daily totals aggregate", async () => {
      const u = await newUser();
      const today = await dayOf();
      const add = (day: string, ml: number) => q(u.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, $3)", [u.id, day, ml]);
      await add(today, 250);
      await add(today, 500);
      await add(await dayOf(-1), 300);
      await expect(add(await dayOf(3), 250)).rejects.toThrow(/out of range/);
      await expect(add(await dayOf(-400), 250)).rejects.toThrow(/out of range/);
      await expect(add(today, 5)).rejects.toThrow(/check/i);
      await expect(add(today, 5001)).rejects.toThrow(/check/i);
      const totals = (await q<{ ml: string }>(u.actor, "select ml::text from public.water_by_day(7) order by day")).rows.map((r) => Number(r.ml));
      expect(totals).toEqual([300, 750]);
      for (let i = 0; i < 98; i++) await add(today, 10); // 2 earlier + 98 = 100 rows today
      await expect(add(today, 250)).rejects.toThrow(/daily limit/);
      await q(u.actor, "update profiles set daily_water_goal_ml = 2500 where id = $1", [u.id]);
      await expect(q(u.actor, "update profiles set daily_water_goal_ml = 100 where id = $1", [u.id])).rejects.toThrow(/check/i);
    }, 30_000);

    it("routines: step limit, one check per step per day, unchecking, day range", async () => {
      const u = await newUser();
      const routine = await mkRoutine(u);
      const step = await mkStep(u, routine);
      const today = await dayOf();
      const check = (day = today) => q(u.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [u.id, step, day]);
      await check();
      await expect(check()).rejects.toThrow(/unique|duplicate/i);
      await expect(check(await dayOf(5))).rejects.toThrow(/out of range/);
      await q(u.actor, "delete from routine_checks where step_id = $1 and day = $2", [step, today]);
      await check();
      for (let i = 1; i < 20; i++) await mkStep(u, routine, `s${i}`);
      await expect(mkStep(u, routine, "21st")).rejects.toThrow(/at most 20 steps/);
      for (let i = 1; i < 10; i++) await q(u.actor, "insert into routines (user_id, name) values ($1, $2)", [u.id, `r${i}`]);
      await expect(q(u.actor, "insert into routines (user_id, name) values ($1, 'eleventh')", [u.id])).rejects.toThrow(/limit/);
    });
  });

  describe("mind (private)", () => {
    it("mood: bounded 1 to 5, day range, per-day limit, daily average aggregate", async () => {
      const u = await newUser();
      const today = await dayOf();
      const log = (mood: number, day = today) => q(u.actor, "insert into mood_logs (user_id, day, mood, note) values ($1, $2, $3, 'ok')", [u.id, day, mood]);
      await log(4);
      await log(2);
      await expect(log(0)).rejects.toThrow(/check/i);
      await expect(log(6)).rejects.toThrow(/check/i);
      await expect(log(3, await dayOf(4))).rejects.toThrow(/out of range/);
      const agg = (await q<{ avg_mood: string; n: string }>(u.actor, "select avg_mood::text, n::text from public.mood_by_day(14)")).rows;
      expect(agg).toHaveLength(1);
      expect(Number(agg[0].avg_mood)).toBe(3);
      expect(Number(agg[0].n)).toBe(2);
      for (let i = 0; i < 8; i++) await log(3);
      await expect(log(3)).rejects.toThrow(/daily limit/);
    });

    it("journal: owner-only, size-bounded, editable, never visible to others", async () => {
      const a = await newUser();
      const b = await newUser();
      const today = await dayOf();
      const id = (await q<{ id: string }>(a.actor, "insert into journal_entries (user_id, day, title, body) values ($1, $2, 'T', 'secret thoughts') returning id", [a.id, today])).rows[0].id;
      expect((await q(b.actor, "select * from journal_entries")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from journal_entries where id = $1", [id])).rows).toHaveLength(0);
      expect((await q(b.actor, "update journal_entries set body = 'pwned' where id = $1", [id])).affectedRows).toBe(0);
      expect((await q(b.actor, "delete from journal_entries where id = $1", [id])).affectedRows).toBe(0);
      await expect(q(b.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, 'x')", [a.id, today])).rejects.toThrow(DENIED);
      await expect(q(anon, "select * from journal_entries")).rejects.toThrow(DENIED);
      await q(a.actor, "update journal_entries set body = 'edited' where id = $1", [id]);
      await expect(q(a.actor, "update journal_entries set day = current_date where id = $1", [id])).rejects.toThrow(DENIED);
      await expect(q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, '')", [a.id, today])).rejects.toThrow(/check/i);
      await expect(q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, $3)", [a.id, today, "x".repeat(10001)])).rejects.toThrow(/check/i);
      await q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, $3)", [a.id, today, "x".repeat(10000)]);
    });
  });

  describe("self-care", () => {
    it("items validate category/interval; logs are one per day; last-done aggregate; archive vs delete", async () => {
      const u = await newUser();
      const today = await dayOf();
      const item = await mkCare(u);
      await expect(q(u.actor, "insert into care_items (user_id, category, title) values ($1, 'tattoos', 'x')", [u.id])).rejects.toThrow(/check/i);
      await expect(q(u.actor, "insert into care_items (user_id, category, title, every_days) values ($1, 'grooming', 'x', 0)", [u.id])).rejects.toThrow(/check/i);
      await expect(q(u.actor, "insert into care_items (user_id, category, title, every_days) values ($1, 'grooming', 'x', 91)", [u.id])).rejects.toThrow(/check/i);
      await q(u.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [u.id, item, await dayOf(-3)]);
      await q(u.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [u.id, item, today]);
      await expect(q(u.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [u.id, item, today])).rejects.toThrow(/unique|duplicate/i);
      const last = (await q<{ last_day: string }>(u.actor, "select to_char(last_day, 'YYYY-MM-DD') last_day from public.care_last_done()")).rows;
      expect(last).toEqual([{ last_day: today }]);
      await q(u.actor, "update care_items set archived_at = now() where id = $1", [item]);
      await q(u.actor, "delete from care_items where id = $1", [item]);
      expect(await count(u, "care_logs")).toBe(0);
    });

    it("limits 40 active care items", async () => {
      const u = await newUser();
      for (let i = 0; i < 40; i++) await mkCare(u, `c${i}`);
      await expect(mkCare(u, "41st")).rejects.toThrow(/limit/);
    }, 30_000);
  });

  describe("isolation", () => {
    it("every new table is private per user, and invisible to anon", async () => {
      const a = await newUser();
      const b = await newUser();
      const today = await dayOf();
      const subject = await mkSubject(a);
      await mkTask(a, subject);
      await startSession(a);
      await q(a.actor, "insert into dsa_problems (user_id, title, platform, difficulty, topic, day) values ($1, 'p', 'other', 'easy', 'bit', $2)", [a.id, today]);
      await q(a.actor, "insert into placement_tasks (user_id, category, title) values ($1, 'hr', 'x')", [a.id]);
      await q(a.actor, "insert into job_applications (user_id, company, role) values ($1, 'c', 'r')", [a.id]);
      await q(a.actor, "select public.log_sleep(now() - interval '9 hours', now() - interval '1 hour', 3)");
      await q(a.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250)", [a.id, today]);
      const routine = await mkRoutine(a);
      const step = await mkStep(a, routine);
      await q(a.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [a.id, step, today]);
      await q(a.actor, "insert into mood_logs (user_id, day, mood) values ($1, $2, 3)", [a.id, today]);
      await q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, 'x')", [a.id, today]);
      const care = await mkCare(a);
      await q(a.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [a.id, care, today]);

      const tables = ["subjects", "study_tasks", "focus_sessions", "dsa_problems", "placement_tasks", "job_applications", "sleep_logs",
        "water_logs", "routines", "routine_steps", "routine_checks", "mood_logs", "journal_entries", "care_items", "care_logs"];
      for (const t of tables) {
        expect(await count(a, t), `${t} (owner)`).toBeGreaterThan(0);
        expect(await count(b, t), `${t} (other user)`).toBe(0);
        await expect(q(anon, `select * from ${t}`), `${t} (anon)`).rejects.toThrow(DENIED);
        if (t === "subjects") await expect(q(b.actor, `delete from ${t}`), `${t} (delete)`).rejects.toThrow(DENIED); // archive-only
        else expect((await q(b.actor, `delete from ${t}`)).affectedRows ?? 0, `${t} (delete)`).toBe(0);
      }
      for (const fn of ["dsa_summary", "care_last_done"]) {
        expect((await q(b.actor, `select * from public.${fn}()`)).rows, fn).toHaveLength(0);
      }
      expect((await q(b.actor, "select * from public.focus_minutes_by_day(7)")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from public.water_by_day(7)")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from public.mood_by_day(7)")).rows).toHaveLength(0);
    });
  });

  it("deleting an account removes every row it owns across all 15 tables and XP, and leaves other users alone", async () => {
    const a = await newUser();
    const b = await newUser();
    const today = await dayOf();
    const bobSubject = await mkSubject(b);

    // A full set of Alice's data, including a completed session that earned XP and a second one tied to a task.
    const subject = await mkSubject(a);
    const task = await mkTask(a, subject);
    const done = await startSession(a, 25);
    await backdate(done, 26);
    await rpc(a.actor, "complete_focus_session", done);
    await rpc(a.actor, "start_focus_session", 25, subject, task);
    await q(a.actor, "insert into dsa_problems (user_id, title, platform, difficulty, topic, day) values ($1, 'p', 'other', 'easy', 'bit', $2)", [a.id, today]);
    await q(a.actor, "insert into placement_tasks (user_id, category, title) values ($1, 'hr', 'x')", [a.id]);
    await q(a.actor, "insert into job_applications (user_id, company, role) values ($1, 'c', 'r')", [a.id]);
    await q(a.actor, "select public.log_sleep(now() - interval '9 hours', now() - interval '1 hour', 3)");
    await q(a.actor, "insert into water_logs (user_id, day, ml) values ($1, $2, 250)", [a.id, today]);
    const step = await mkStep(a, await mkRoutine(a));
    await q(a.actor, "insert into routine_checks (user_id, step_id, day) values ($1, $2, $3)", [a.id, step, today]);
    await q(a.actor, "insert into mood_logs (user_id, day, mood) values ($1, $2, 3)", [a.id, today]);
    await q(a.actor, "insert into journal_entries (user_id, day, body) values ($1, $2, 'x')", [a.id, today]);
    await q(a.actor, "insert into care_logs (user_id, item_id, day) values ($1, $2, $3)", [a.id, await mkCare(a), today]);
    expect(await totalXp(a)).toBe(10);

    const tables = ["subjects", "study_tasks", "focus_sessions", "dsa_problems", "placement_tasks", "job_applications", "sleep_logs",
      "water_logs", "routines", "routine_steps", "routine_checks", "mood_logs", "journal_entries", "care_items", "care_logs", "xp_events", "profiles"];
    for (const t of tables) {
      const col = t === "profiles" ? "id" : "user_id";
      const before = await q<{ c: string }>(admin, `select count(*)::text c from ${t} where ${col} = $1`, [a.id]);
      expect(Number(before.rows[0].c), `${t} before`).toBeGreaterThan(0);
    }

    await q(admin, "delete from auth.users where id = $1", [a.id]);

    for (const t of tables) {
      const col = t === "profiles" ? "id" : "user_id";
      const after = await q<{ c: string }>(admin, `select count(*)::text c from ${t} where ${col} = $1`, [a.id]);
      expect(Number(after.rows[0].c), `${t} after`).toBe(0);
    }
    const bob = await q<{ c: string }>(admin, "select count(*)::text c from subjects where id = $1", [bobSubject]);
    expect(Number(bob.rows[0].c)).toBe(1);
  });

  it("every new table has RLS enabled", async () => {
    const r = await q<{ relname: string; relrowsecurity: boolean }>(
      admin, "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.map((t) => t.relname)).toEqual(expect.arrayContaining(["subjects", "focus_sessions", "sleep_logs", "journal_entries", "care_logs"]));
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });
});
