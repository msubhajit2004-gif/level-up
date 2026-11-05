import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const BASE = [
  "0001_init.sql",
  "0002_security_hardening.sql",
  "0003_habits_goals_xp.sql",
  "0004_fitness_nutrition.sql",
];
// Default: the 0005 stack, then the same suite on top of 0006 (0006 replaces award_xp again: regression check).
// PHASE4_MIGRATIONS overrides with one explicit stack (used by the mutation runner).
const STACKS: [string, string[]][] = process.env.PHASE4_MIGRATIONS
  ? [["override", process.env.PHASE4_MIGRATIONS.split(",")]]
  : [
      ["0001-0005", [...BASE, "0005_body_vision.sql"]],
      ["0001-0006", [...BASE, "0005_body_vision.sql", "0006_academics_lifestyle.sql"]],
      ["0001-0007", [...BASE, "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql"]],
      ["0001-0008", [...BASE, "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql"]],
    ];

describe.each(STACKS)("Phase 4 on %s: BODY VISION + BODY LEVEL", (_name, MIGRATIONS) => {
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

  /** A user with an adult profile (needed for weight-loss goals). */
  async function newUser(profile: boolean | { birthYearOffset: number } = true): Promise<U> {
    const id = await signUp(db, `p4u${n++}@example.com`, { display_name: "T" });
    const u: U = { id, actor: { kind: "user", id } };
    if (profile) {
      const offset = typeof profile === "object" ? profile.birthYearOffset : 30;
      await q(u.actor, "update profiles set height_cm = 175, sex = 'male', birth_year = extract(year from now())::int - $2 where id = $1", [id, offset]);
    }
    return u;
  }

  /** Date label of a moment `hoursAgo` hours back (UTC users), shifted by dayOffset. */
  const dayOf = async (hoursAgo: number, dayOffset = 0) =>
    (await q<{ d: string }>(admin, "select to_char(((now() - make_interval(hours => $1)) at time zone 'UTC')::date + $2::int, 'YYYY-MM-DD') d", [hoursAgo, dayOffset])).rows[0].d;

  /** Insert a weigh-in as if it had been recorded `hoursAgo` hours ago (time-travel for the verification clock). */
  async function seedWeigh(u: U, o: { hoursAgo: number; kg: number; dayOffset?: number }) {
    const day = await dayOf(o.hoursAgo, o.dayOffset ?? 0);
    const r = await q<{ id: string }>(
      admin,
      "insert into weight_logs (user_id, day, weight_kg, created_at, updated_at) values ($1, $2, $3, now() - make_interval(hours => $4), now() - make_interval(hours => $4)) returning id",
      [u.id, day, o.kg, o.hoursAgo]);
    return { id: r.rows[0].id, day };
  }
  async function seedPhoto(u: U, o: { day: string; hoursAgo: number }) {
    await q(admin, "insert into body_photos (user_id, day, pose, storage_path, created_at) values ($1, $2, 'front', $4 || '/body/' || gen_random_uuid() || '.jpg', now() - make_interval(hours => $3))", [u.id, o.day, o.hoursAgo, u.id]);
  }
  const today = async () => dayOf(0);

  /** Real start weigh-in + real goal, then age the goal by 10 days so seeded history counts as "after the goal". */
  async function startGoal(u: U, startKg: number, targetKg: number, step = 1) {
    await rpc(u.actor, "log_weight", await today(), startKg);
    const g = await rpc<{ goal_id: string; start_weight_kg: string }>(u.actor, "set_body_goal", targetKg, step);
    await q(admin, "update body_goals set created_at = created_at - interval '10 days' where id = $1", [g.goal_id]);
    return g.goal_id;
  }
  const milestones = async (u: U) =>
    (await q<{ k: number; weight_kg: string; evidence_weight_log_id: string | null }>(u.actor,
      "select m.k, m.weight_kg, m.evidence_weight_log_id from body_milestones m join body_goals g on g.id = m.goal_id where g.archived_at is null order by m.k")).rows;
  const level = async (u: U) => 1 + (await milestones(u)).length;
  const statusOf = async (u: U, kg: number) =>
    (await q<{ status: string; weight_kg: string }>(u.actor, "select status, weight_kg from public.get_weighin_status()")).rows.find((r) => Number(r.weight_kg) === kg)?.status;
  const totalXp = async (u: U) => Number((await q<{ r: string }>(u.actor, "select public.get_total_xp() r")).rows[0].r);

  /** Evidence (with same-day photo) recorded 6 days ago, optionally followed by a confirmation recorded 2 days ago. */
  async function evidence(u: U, kg: number, o: { photoHoursAgo?: number | null; dayOffset?: number } = {}) {
    const e = await seedWeigh(u, { hoursAgo: 144, kg, dayOffset: o.dayOffset });
    if (o.photoHoursAgo !== null) await seedPhoto(u, { day: e.day, hoursAgo: o.photoHoursAgo ?? 143 });
    return e;
  }

  describe("verification and unlocking", () => {
    it("photo + a confirming weigh-in 3+ days later unlocks the milestone; each step shows in the status", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const e = await seedWeigh(u, { hoursAgo: 144, kg: 78.4 });
      expect(await statusOf(u, 78.4)).toBe("needs_photo");
      await seedPhoto(u, { day: e.day, hoursAgo: 143 });
      expect(await statusOf(u, 78.4)).toBe("awaiting_confirmation");
      expect(await milestones(u)).toHaveLength(0);
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await statusOf(u, 78.4)).toBe("verified");
      const ms = await milestones(u);
      expect(ms.map((m) => Number(m.weight_kg))).toEqual([79]); // floor(80 - 78.4) = 1 step
      expect(ms[0].evidence_weight_log_id).toBe(e.id);
      expect(await level(u)).toBe(2);
    });

    it("one verified weigh-in unlocks every kilogram it passes", async () => {
      const u = await newUser();
      await startGoal(u, 80, 70);
      await evidence(u, 76.9);
      await seedWeigh(u, { hoursAgo: 48, kg: 77 });
      expect((await milestones(u)).map((m) => Number(m.weight_kg))).toEqual([79, 78, 77]);
      expect(await level(u)).toBe(4);
    });

    it("never unlocks beyond the goal's target", async () => {
      const u = await newUser();
      await startGoal(u, 80, 78);
      await evidence(u, 74);
      await seedWeigh(u, { hoursAgo: 48, kg: 74 });
      expect((await milestones(u)).map((m) => Number(m.weight_kg))).toEqual([79, 78]);
    });

    it("the confirmation tolerance is one-sided: continuing to lose confirms, regaining does not", async () => {
      const keep = await newUser();
      await startGoal(keep, 80, 70);
      await evidence(keep, 78.4);
      await seedWeigh(keep, { hoursAgo: 48, kg: 77.0 });
      expect(await statusOf(keep, 78.4)).toBe("verified");

      const regain = await newUser();
      await startGoal(regain, 80, 70);
      await evidence(regain, 78.4);
      await seedWeigh(regain, { hoursAgo: 48, kg: 79.2 }); // 0.8 kg above: outside the 0.5 kg tolerance
      expect(await statusOf(regain, 78.4)).toBe("awaiting_confirmation");
      expect(await milestones(regain)).toHaveLength(0);
    });

    it("works for weight-gain goals (mirrored)", async () => {
      const u = await newUser(false);
      await startGoal(u, 70, 75);
      await evidence(u, 73.1);
      await seedWeigh(u, { hoursAgo: 48, kg: 72.9 });
      expect((await milestones(u)).map((m) => Number(m.weight_kg))).toEqual([71, 72, 73]);
      const worse = await newUser(false);
      await startGoal(worse, 70, 75);
      await evidence(worse, 73.1);
      await seedWeigh(worse, { hoursAgo: 48, kg: 72.4 }); // fell more than 0.5 kg below the evidence
      expect(await milestones(worse)).toHaveLength(0);
    });

    it("the confirmation clock follows when entries were RECORDED, not their day labels", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const e = await seedWeigh(u, { hoursAgo: 144, kg: 78.4, dayOffset: 1 }); // label is a day later than recorded
      await seedPhoto(u, { day: e.day, hoursAgo: 143 });
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6, dayOffset: -1 }); // labels only 2 days apart, recorded 4 days apart
      expect(await statusOf(u, 78.4)).toBe("verified");
      expect(await milestones(u)).toHaveLength(1);
    });

    it("cannot be done in one sitting: weigh-in, photo and confirmation recorded now do not unlock", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const t = await today();
      await rpc(u.actor, "log_weight", t, 78.5);
      await q(u.actor, "insert into body_photos (user_id, day, pose, storage_path) values ($1, $2, 'front', $3)", [u.id, t, `${u.id}/body/a.jpg`]);
      await rpc(u.actor, "log_weight", t, 78.4); // re-saving a different value just now still counts as 'now'
      const yesterday = await dayOf(24);
      await rpc(u.actor, "log_weight", yesterday, 78.3);
      expect(await statusOf(u, 78.4)).toBe("awaiting_confirmation");
      expect(await milestones(u)).toHaveLength(0);
    });

    it("back-dated entries are kept for history but can never be evidence", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const e = await seedWeigh(u, { hoursAgo: 144, kg: 78.4, dayOffset: -5 }); // recorded 6 days ago, labelled 11 days ago
      await seedPhoto(u, { day: e.day, hoursAgo: 143 });
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await statusOf(u, 78.4)).toBe("backdated");
      expect(await milestones(u)).toHaveLength(0);

      // The same through the real API: a weigh-in logged now for an old date is back-dated.
      const v = await newUser();
      await startGoal(v, 80, 75);
      await rpc(v.actor, "log_weight", await dayOf(24 * 10), 79.5);
      expect(await statusOf(v, 79.5)).toBe("backdated");
    });

    it("editing an old entry makes it back-dated: you cannot retroactively verify by editing", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const e = await evidence(u, 78.4);
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await milestones(u)).toHaveLength(1);
      await rpc(u.actor, "log_weight", e.day, 77.9);
      expect(await statusOf(u, 77.9)).toBe("backdated");
      expect(await milestones(u)).toHaveLength(1); // the earlier unlock is a ratchet and stays
    });

    it("re-saving an unchanged weight does not touch the row (cannot restart a clock by accident)", async () => {
      const u = await newUser(false);
      const t = await today();
      await rpc(u.actor, "log_weight", t, 80);
      const a = (await q<{ t: string }>(u.actor, "select updated_at::text t from weight_logs")).rows[0].t;
      await rpc(u.actor, "log_weight", t, 80);
      const b = (await q<{ t: string }>(u.actor, "select updated_at::text t from weight_logs")).rows[0].t;
      expect(b).toBe(a);
    });

    it("a photo uploaded long after the weigh-in, for another day, or old progress photos do not verify", async () => {
      const late = await newUser();
      await startGoal(late, 80, 75);
      const e1 = await seedWeigh(late, { hoursAgo: 144, kg: 78.4 });
      await seedPhoto(late, { day: e1.day, hoursAgo: 60 }); // 84h after the weigh-in
      await seedWeigh(late, { hoursAgo: 48, kg: 78.6 });
      expect(await statusOf(late, 78.4)).toBe("needs_photo");

      const other = await newUser();
      await startGoal(other, 80, 75);
      const e2 = await seedWeigh(other, { hoursAgo: 144, kg: 78.4 });
      await seedPhoto(other, { day: await dayOf(144, -1), hoursAgo: 143 }); // photo labelled for a different day
      await seedWeigh(other, { hoursAgo: 48, kg: 78.6 });
      expect(await statusOf(other, 78.4)).toBe("needs_photo");
      expect(e2.day).not.toBe(await dayOf(144, -1));
      expect(await milestones(late)).toHaveLength(0);
      expect(await milestones(other)).toHaveLength(0);
    });

    it("weigh-ins recorded before the goal existed never count toward it", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75); // goal created 10 days ago
      const e = await seedWeigh(u, { hoursAgo: 288, kg: 78.4 }); // recorded 12 days ago
      await seedPhoto(u, { day: e.day, hoursAgo: 287 });
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await statusOf(u, 78.4)).toBeUndefined();
      expect(await milestones(u)).toHaveLength(0);
    });

    it("unlocks are a ratchet: deleting the evidence later does not revoke them", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      await evidence(u, 78.4);
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await level(u)).toBe(2);
      await q(u.actor, "delete from weight_logs where weight_kg = 78.4");
      await q(u.actor, "delete from body_photos");
      expect(await level(u)).toBe(2);
      expect((await milestones(u))[0].evidence_weight_log_id).toBeNull();
    });
  });

  describe("goals", () => {
    it("a new goal resets the level; old evidence cannot be re-used; the old goal keeps its final level", async () => {
      const u = await newUser();
      const first = await startGoal(u, 80, 75);
      await evidence(u, 77.9);
      await seedWeigh(u, { hoursAgo: 48, kg: 78 });
      expect(await level(u)).toBe(3);

      const second = await rpc<{ goal_id: string }>(u.actor, "set_body_goal", 70, 1);
      expect(second.goal_id).not.toBe(first);
      expect(await level(u)).toBe(1);
      // Any new record re-runs the unlocker; the old verified evidence predates the new goal and must not count.
      await rpc(u.actor, "log_weight", await today(), 79.8); // a real write: changes the weight, so the trigger runs the unlocker
      expect(await level(u)).toBe(1);
      const archived = await q<{ final_level: number }>(u.actor, "select final_level from body_goals where id = $1", [first]);
      expect(archived.rows[0].final_level).toBe(3);
      await expect(q(u.actor, "select 1 from body_goals where user_id = $1 and archived_at is null", [u.id])).resolves.toMatchObject({ rows: [{ "?column?": 1 }] });
    });

    it("the start weight comes from the server and needs a fresh, contemporaneous weigh-in", async () => {
      const noLogs = await newUser();
      await expect(rpc(noLogs.actor, "set_body_goal", 75)).rejects.toThrow(/Log your weight today/);

      const stale = await newUser();
      await seedWeigh(stale, { hoursAgo: 24 * 5, kg: 80 }); // recorded 5 days ago
      await expect(rpc(stale.actor, "set_body_goal", 75)).rejects.toThrow(/Log your weight today/);

      const backdated = await newUser();
      await rpc(backdated.actor, "log_weight", await dayOf(24 * 20), 80); // recorded now, labelled 20 days ago
      await expect(rpc(backdated.actor, "set_body_goal", 75)).rejects.toThrow(/Log your weight today/);

      const args = await q<{ names: string[] }>(admin, "select proargnames names from pg_proc where proname = 'set_body_goal' and pronamespace = 'public'::regnamespace");
      expect(args.rows[0].names).toEqual(["p_target_kg", "p_step_kg"]); // no client-supplied start weight
    });

    it("start weight is taken from the latest real weigh-in", async () => {
      const u = await newUser();
      await rpc(u.actor, "log_weight", await today(), 82.3);
      const g = await rpc<{ start_weight_kg: string }>(u.actor, "set_body_goal", 77);
      expect(Number(g.start_weight_kg)).toBe(82.3);
    });

    it("weight-loss guardrails: adults with height only, never below BMI 18.5; step and size limits", async () => {
      const noProfile = await newUser(false);
      await rpc(noProfile.actor, "log_weight", await today(), 80);
      await expect(rpc(noProfile.actor, "set_body_goal", 75)).rejects.toThrow(/height and birth year/);
      expect(await rpc(noProfile.actor, "set_body_goal", 85)).toBeTruthy(); // gaining needs no profile

      const minor = await newUser({ birthYearOffset: 15 });
      await rpc(minor.actor, "log_weight", await today(), 60);
      await expect(rpc(minor.actor, "set_body_goal", 55)).rejects.toThrow(/adults/);

      const u = await newUser(); // 175 cm: BMI 18.5 is ~56.7 kg
      await rpc(u.actor, "log_weight", await today(), 70);
      await expect(rpc(u.actor, "set_body_goal", 55)).rejects.toThrow(/BMI below 18.5/);
      await expect(rpc(u.actor, "set_body_goal", 69.8, 1)).rejects.toThrow(/at least one step/);
      await expect(rpc(u.actor, "set_body_goal", 65, 0.1)).rejects.toThrow(/step must be between/);
      await expect(rpc(u.actor, "set_body_goal", 65, 9)).rejects.toThrow(/step must be between/);
      expect(await rpc(u.actor, "set_body_goal", 62, 0.5)).toBeTruthy();
    });

    it("limits a goal to 200 milestones", async () => {
      const u = await newUser(false);
      await rpc(u.actor, "log_weight", await today(), 45);
      await expect(rpc(u.actor, "set_body_goal", 300, 1)).rejects.toThrow(/too many milestones/); // 255 steps
      expect(await rpc(u.actor, "set_body_goal", 200, 1)).toBeTruthy(); // 155 steps
    });

    it("only one goal is active at a time; archiving ends it", async () => {
      const u = await newUser();
      await rpc(u.actor, "log_weight", await today(), 80);
      await rpc(u.actor, "set_body_goal", 75);
      await rpc(u.actor, "set_body_goal", 72);
      const active = await q<{ c: string }>(u.actor, "select count(*)::text c from body_goals where archived_at is null");
      expect(Number(active.rows[0].c)).toBe(1);
      await rpc(u.actor, "archive_body_goal");
      const none = await q<{ c: string }>(u.actor, "select count(*)::text c from body_goals where archived_at is null");
      expect(Number(none.rows[0].c)).toBe(0);
    });
  });

  describe("weight plausibility", () => {
    it("rejects typos against the nearest earlier and later weigh-ins and names the neighbour", async () => {
      const u = await newUser(false);
      await rpc(u.actor, "log_weight", await dayOf(24 * 3), 80); // first entry is never rejected
      await expect(rpc(u.actor, "log_weight", await dayOf(24 * 2), 8)).rejects.toThrow(/80(\.0+)? kg on/);
      await expect(rpc(u.actor, "log_weight", await dayOf(24 * 2), 800)).rejects.toThrow();
      await rpc(u.actor, "log_weight", await dayOf(24 * 2), 81.5); // ordinary fluctuation
      await expect(rpc(u.actor, "log_weight", await dayOf(24), 86)).rejects.toThrow(/Please check the number/); // 4.5 kg in a day
      // Out-of-order entry checked against the LATER neighbour too.
      await expect(rpc(u.actor, "log_weight", await dayOf(24 * 10), 120)).rejects.toThrow(/Please check the number/);
      await rpc(u.actor, "log_weight", await dayOf(24 * 10), 79);
    });

    it("allows large real changes over long gaps", async () => {
      const u = await newUser(false);
      await rpc(u.actor, "log_weight", await dayOf(24 * 60), 100);
      await rpc(u.actor, "log_weight", await dayOf(0), 88);
    });
  });

  describe("security", () => {
    it("clients cannot write goals, milestones or the unlocker", async () => {
      const u = await newUser();
      const g = await startGoal(u, 80, 75);
      await expect(q(u.actor, "insert into body_goals (user_id, start_weight_kg, target_weight_kg, step_kg, start_day) values ($1, 120, 60, 1, current_date)", [u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update body_goals set target_weight_kg = 79 where id = $1", [g])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "delete from body_goals where id = $1", [g])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "insert into body_milestones (goal_id, user_id, k, weight_kg) values ($1, $2, 1, 79)", [g, u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update body_milestones set k = 99")).rejects.toThrow(DENIED);
      await expect(q(u.actor, "delete from body_milestones")).rejects.toThrow(DENIED);
      for (const fn of ["refresh_body_milestones", "weighin_verification", "archive_active_body_goal"]) {
        await expect(rpc(u.actor, fn, u.id), fn).rejects.toThrow(DENIED);
      }
      await expect(rpc(anon, "get_weighin_status")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "set_body_goal", 70)).rejects.toThrow(DENIED);
      await expect(rpc(anon, "archive_body_goal")).rejects.toThrow(DENIED);
    });

    it("everything is private per user", async () => {
      const a = await newUser();
      const b = await newUser();
      await startGoal(a, 80, 75);
      await evidence(a, 78.4);
      await seedWeigh(a, { hoursAgo: 48, kg: 78.6 });
      expect(await milestones(a)).toHaveLength(1);
      expect((await q(b.actor, "select * from body_goals")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from body_milestones")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from body_photos")).rows).toHaveLength(0);
      expect((await q(b.actor, "select * from public.get_weighin_status()")).rows).toHaveLength(0);
    });

    it("body photos: own /body/ folder only, server-set timestamps, caps", async () => {
      const a = await newUser();
      const b = await newUser();
      const t = await today();
      const ins = (u: U, path: string, day = t) =>
        q(u.actor, "insert into body_photos (user_id, day, pose, storage_path) values ($1, $2, 'front', $3)", [u.id, day, path]);
      await ins(a, `${a.id}/body/one.jpg`);
      for (const bad of [`${b.id}/body/x.jpg`, `${a.id}/meals/x.jpg`, `${a.id}/x.jpg`, `${a.id}/body/../${b.id}/x.jpg`, `${a.id}/body/a/b.jpg`]) {
        await expect(ins(a, bad), bad).rejects.toThrow(/check|row-level/i);
      }
      await expect(ins(a, `${a.id}/body/one.jpg`)).rejects.toThrow(/unique|duplicate/i);
      await expect(ins(a, `${a.id}/body/p2.jpg`, await dayOf(24 * 400))).rejects.toThrow(/out of range/);
      await expect(q(a.actor, "insert into body_photos (user_id, day, pose, storage_path, created_at) values ($1, $2, 'front', $3, now() - interval '5 days')", [a.id, t, `${a.id}/body/t.jpg`])).rejects.toThrow(DENIED);
      await expect(q(a.actor, "insert into body_photos (user_id, day, pose, storage_path) values ($1, $2, 'upside', $3)", [a.id, t, `${a.id}/body/u.jpg`])).rejects.toThrow(/check/i);
      await q(a.actor, "update body_photos set note = 'week 1'");
      await expect(q(a.actor, "update body_photos set storage_path = $1", [`${a.id}/body/z.jpg`])).rejects.toThrow(DENIED);
      await expect(q(a.actor, "update body_photos set day = $1", [await dayOf(24)])).rejects.toThrow(DENIED);
      for (let i = 1; i < 12; i++) await ins(a, `${a.id}/body/f${i}.jpg`);
      await expect(ins(a, `${a.id}/body/over.jpg`)).rejects.toThrow(/daily limit/);
      expect((await q(b.actor, "update body_photos set note = 'x'")).affectedRows).toBe(0);
    });

    it("body_rules are readable but not writable; profile inputs are bounded", async () => {
      const u = await newUser();
      expect(Number((await q<{ c: number }>(u.actor, "select confirm_days c from body_rules")).rows[0].c)).toBe(3);
      await expect(q(u.actor, "update body_rules set confirm_days = 0")).rejects.toThrow(DENIED);
      await expect(q(anon, "select * from body_rules")).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update profiles set height_cm = 99 where id = $1", [u.id])).rejects.toThrow(/check/i);
      await expect(q(u.actor, "update profiles set sex = 'x' where id = $1", [u.id])).rejects.toThrow(/check/i);
      await expect(q(u.actor, "update profiles set activity_level = 'extreme' where id = $1", [u.id])).rejects.toThrow(/check/i);
    });
  });

  describe("BODY LEVEL is independent of LIFE LEVEL", () => {
    it("unlocking milestones never changes XP, and XP activity never changes BODY LEVEL", async () => {
      const u = await newUser();
      await startGoal(u, 80, 75);
      const xpBefore = await totalXp(u);
      await evidence(u, 78.4);
      await seedWeigh(u, { hoursAgo: 48, kg: 78.6 });
      expect(await level(u)).toBe(2);
      expect(await totalXp(u)).toBe(xpBefore);
      const sources = await q<{ c: string }>(admin, "select count(*)::text c from xp_events where user_id = $1", [u.id]);
      expect(Number(sources.rows[0].c)).toBe(0);

      const h = (await q<{ id: string }>(u.actor, "insert into habits (user_id, title) values ($1, 'Read') returning id", [u.id])).rows[0].id;
      const g = (await q<{ id: string }>(u.actor, "insert into goals (user_id, title) values ($1, 'G') returning id", [u.id])).rows[0].id;
      await rpc(u.actor, "complete_habit", h);
      await rpc(u.actor, "complete_goal", g);
      await rpc(u.actor, "log_workout", "strength", "Legs", 40);
      expect(await totalXp(u)).toBe(80);
      expect(await level(u)).toBe(2);
      expect(await milestones(u)).toHaveLength(1);
    });
  });

  it("every new table has RLS enabled", async () => {
    const r = await q<{ relname: string; relrowsecurity: boolean }>(
      admin, "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.map((t) => t.relname)).toEqual(expect.arrayContaining(["body_photos", "body_goals", "body_milestones", "body_rules"]));
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
  });
});
