import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

const DENIED = /row-level security|permission denied/i;
const SEED_DIR = join(import.meta.dirname, "..", "seed", "foods");
const manifest = JSON.parse(readFileSync(join(SEED_DIR, "manifest.json"), "utf8")) as { foods: number; files: string[] };

// Default: the 0004 stack, then the same suite on top of 0005 (0005 replaces log_weight, so this is a regression check).
// PHASE3_MIGRATIONS overrides with one explicit stack (used by the mutation runner).
const BASE4 = ["0001_init.sql", "0002_security_hardening.sql", "0003_habits_goals_xp.sql", "0004_fitness_nutrition.sql"];
const STACKS: [string, string[]][] = process.env.PHASE3_MIGRATIONS
  ? [["override", process.env.PHASE3_MIGRATIONS.split(",")]]
  : [
      ["0001-0004", BASE4],
      ["0001-0005", [...BASE4, "0005_body_vision.sql"]],
      ["0001-0006", [...BASE4, "0005_body_vision.sql", "0006_academics_lifestyle.sql"]],
      ["0001-0007", [...BASE4, "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql"]],
      ["0001-0008", [...BASE4, "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql"]],
    ];

describe.each(STACKS)("Phase 3 on %s: fitness + nutrition (real USDA seed)", (_name, MIGRATIONS) => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const anon: Actor = { kind: "anon" };

  beforeAll(async () => {
    db = await createDb([...MIGRATIONS, ...manifest.files.map((f) => `seed/foods/${f}`)]);
  }, 60_000);
  afterAll(() => db.close());

  type U = { id: string; actor: Actor };
  async function newUser(): Promise<U> {
    const id = await signUp(db, `p3u${n++}@example.com`, { display_name: "T" });
    return { id, actor: { kind: "user", id } };
  }
  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  const rpc = async <T = Record<string, unknown>>(actor: Actor, fn: string, ...args: unknown[]) => {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    return (await q<{ r: T }>(actor, `select public.${fn}(${ph}) as r`, args)).rows[0].r;
  };
  const today = async (u?: U) =>
    (await q<{ d: string }>(admin, `select to_char((now() at time zone coalesce((select timezone from profiles where id = $1), 'UTC'))::date, 'YYYY-MM-DD') d`, [u?.id ?? null])).rows[0].d;
  const dayOffset = async (u: U, delta: number) =>
    (await q<{ d: string }>(admin, `select to_char((now() at time zone coalesce((select timezone from profiles where id = $1), 'UTC'))::date + $2::int, 'YYYY-MM-DD') d`, [u.id, delta])).rows[0].d;
  const totalXp = async (u: U) => Number((await q<{ r: string }>(u.actor, "select public.get_total_xp() r")).rows[0].r);
  async function foodByName(desc: string) {
    const r = await q<{ fdc_id: string; kcal_100g: string; protein_100g: string; carbs_100g: string; fat_100g: string }>(
      admin, "select fdc_id, kcal_100g, protein_100g, carbs_100g, fat_100g from foods where description = $1", [desc]);
    expect(r.rows, `food "${desc}" should exist in the seed`).toHaveLength(1);
    return r.rows[0];
  }
  async function logMeal(u: U, foodId: string | number, grams: number, opts: { day?: string; meal?: string } = {}) {
    const day = opts.day ?? (await today(u));
    return q<{ id: string; kcal: string; protein_g: string; carbs_g: string; fat_g: string }>(
      u.actor,
      "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, $2, $3, $4, $5) returning id, kcal, protein_g, carbs_g, fat_g",
      [u.id, day, opts.meal ?? "lunch", foodId, grams]);
  }

  describe("food database (real data)", () => {
    it("imports exactly the manifest's foods, all with complete core nutrients", async () => {
      const total = await q<{ c: string }>(admin, "select count(*)::text c from foods");
      expect(Number(total.rows[0].c)).toBe(manifest.foods);
      expect(manifest.foods).toBeGreaterThan(7000);
      const bad = await q<{ c: string }>(admin, "select count(*)::text c from foods where kcal_100g is null or protein_100g is null or carbs_100g is null or fat_100g is null");
      expect(Number(bad.rows[0].c)).toBe(0);
      // Real-data quirk, kept deliberately: USDA lists stevia powder (170679) as 0 kcal with 100 g "carbohydrate by
      // difference" because the sweetener is not digested. Any other zero-kcal food with macros is a surprise.
      const zeroKcalWithMacros = await q<{ fdc_id: string }>(
        admin, "select fdc_id::text from foods where kcal_100g = 0 and (protein_100g + carbs_100g + fat_100g) > 5 order by fdc_id");
      expect(zeroKcalWithMacros.rows.map((r) => r.fdc_id)).toEqual(["170679"]);
    });

    it("re-running a seed file is idempotent (on conflict do nothing)", async () => {
      const sql = readFileSync(join(SEED_DIR, manifest.files[0]), "utf8");
      const before = Number((await q<{ c: string }>(admin, "select count(*)::text c from foods")).rows[0].c);
      await db.exec(sql);
      const after = Number((await q<{ c: string }>(admin, "select count(*)::text c from foods")).rows[0].c);
      expect(after).toBe(before);
    });

    it("values are plausible for well-known foods", async () => {
      const egg = await foodByName("Egg, whole, raw, fresh");
      expect(Number(egg.kcal_100g)).toBeGreaterThan(130);
      expect(Number(egg.kcal_100g)).toBeLessThan(160);
      expect(Number(egg.protein_100g)).toBeGreaterThan(11);
      const oil = await q<{ kcal_100g: string; fat_100g: string }>(admin, "select kcal_100g, fat_100g from foods where description ilike 'Oil, olive, salad or cooking' limit 1");
      expect(Number(oil.rows[0].kcal_100g)).toBeGreaterThan(850);
      expect(Number(oil.rows[0].fat_100g)).toBeGreaterThan(95);
    });

    it("is read-only for users and invisible to anon", async () => {
      const u = await newUser();
      expect((await q(u.actor, "select 1 from foods limit 1")).rows).toHaveLength(1);
      await expect(q(u.actor, "insert into foods (fdc_id, description, kcal_100g, protein_100g, carbs_100g, fat_100g, source) values (1, 'x', 1, 1, 1, 1, 'x')")).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update foods set kcal_100g = 0")).rejects.toThrow(DENIED);
      await expect(q(u.actor, "delete from foods")).rejects.toThrow(DENIED);
      await expect(q(anon, "select * from foods limit 1")).rejects.toThrow(DENIED);
    });
  });

  describe("search_foods", () => {
    const search = async (u: U, term: string, limit?: number) =>
      (await q<{ description: string; kcal_100g: string }>(u.actor, "select description, kcal_100g from public.search_foods($1, $2)", [term, limit ?? 25])).rows;

    it("finds real foods with sensible top hits", async () => {
      const u = await newUser();
      const chicken = await search(u, "chicken breast");
      expect(chicken.length).toBeGreaterThan(3);
      for (const r of chicken.slice(0, 5)) expect(r.description.toLowerCase()).toMatch(/chicken.*breast|breast.*chicken/);
      expect(Number(chicken[0].kcal_100g)).toBeGreaterThan(60);
      expect(Number(chicken[0].kcal_100g)).toBeLessThan(300);

      expect((await search(u, "egg")).length).toBeGreaterThan(5);
      const rice = await search(u, "rice cooked");
      expect(rice.length).toBeGreaterThan(0);
      for (const r of rice.slice(0, 3)) expect(r.description.toLowerCase()).toMatch(/rice/);
      expect((await search(u, "brocc")).some((r) => /broccoli/i.test(r.description))).toBe(true); // prefix match
    });

    it("never throws on hostile input and never touches the table", async () => {
      const u = await newUser();
      for (const bad of ["", "   ", "'); drop table foods;--", "&&&", "a:*b", "!!", "(((", "\\", "a | b", "jalapeño", "\u0000x".replace("\u0000", "")]) {
        await expect(search(u, bad), JSON.stringify(bad)).resolves.toBeInstanceOf(Array);
      }
      expect(await search(u, "&&&")).toEqual([]);
      expect(await search(u, "")).toEqual([]);
      const count = await q<{ c: string }>(admin, "select count(*)::text c from foods");
      expect(Number(count.rows[0].c)).toBe(manifest.foods);
    });

    it("clamps the result limit and is not callable by anon", async () => {
      const u = await newUser();
      expect((await search(u, "chicken", 10000)).length).toBeLessThanOrEqual(50);
      expect((await search(u, "chicken", 0)).length).toBe(1);
      await expect(q(anon, "select * from public.search_foods('egg')")).rejects.toThrow(DENIED);
    });
  });

  describe("meal logs: nutrition can only come from foods", () => {
    it("snapshots calories and macros from the food entry", async () => {
      const u = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      const r = (await logMeal(u, egg.fdc_id, 150)).rows[0];
      const round1 = (x: number) => Math.round(x * 10) / 10;
      expect(Number(r.kcal)).toBeCloseTo(round1((Number(egg.kcal_100g) * 150) / 100), 1);
      expect(Number(r.protein_g)).toBeCloseTo(round1((Number(egg.protein_100g) * 150) / 100), 1);
      expect(Number(r.carbs_g)).toBeCloseTo(round1((Number(egg.carbs_100g) * 150) / 100), 1);
      expect(Number(r.fat_g)).toBeCloseTo(round1((Number(egg.fat_100g) * 150) / 100), 1);
    });

    it("rejects client-supplied nutrition, unknown foods and bad amounts", async () => {
      const u = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      const day = await today(u);
      await expect(q(u.actor, "insert into meal_logs (user_id, day, meal_type, food_id, grams, kcal, protein_g, carbs_g, fat_g) values ($1,$2,'lunch',$3,100,1,1,1,1)", [u.id, day, egg.fdc_id])).rejects.toThrow(DENIED);
      await expect(logMeal(u, 999999999, 100)).rejects.toThrow(/unknown food|foreign key/i);
      await expect(logMeal(u, egg.fdc_id, 0)).rejects.toThrow(/check/i);
      await expect(logMeal(u, egg.fdc_id, 5001)).rejects.toThrow(/check/i);
      await expect(logMeal(u, egg.fdc_id, 100, { meal: "brunch" })).rejects.toThrow(/check/i);
    });

    it("recomputes when grams change; kcal / food_id cannot be edited directly", async () => {
      const u = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      const id = (await logMeal(u, egg.fdc_id, 100)).rows[0].id;
      await q(u.actor, "update meal_logs set grams = 200 where id = $1", [id]);
      const r = (await q<{ kcal: string }>(u.actor, "select kcal from meal_logs where id = $1", [id])).rows[0];
      expect(Number(r.kcal)).toBeCloseTo(Number(egg.kcal_100g) * 2, 0);
      await expect(q(u.actor, "update meal_logs set kcal = 1 where id = $1", [id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update meal_logs set food_id = 1 where id = $1", [id])).rejects.toThrow(DENIED);
    });

    it("past entries keep their snapshot if the food is later corrected", async () => {
      const u = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      const id = (await logMeal(u, egg.fdc_id, 100)).rows[0].id;
      const before = (await q<{ kcal: string }>(u.actor, "select kcal from meal_logs where id = $1", [id])).rows[0].kcal;
      await q(admin, "update foods set kcal_100g = 1 where fdc_id = $1", [egg.fdc_id]);
      const after = (await q<{ kcal: string }>(u.actor, "select kcal from meal_logs where id = $1", [id])).rows[0].kcal;
      await q(admin, "update foods set kcal_100g = $2 where fdc_id = $1", [egg.fdc_id, egg.kcal_100g]); // restore
      expect(after).toBe(before);
    });

    it("is private per user", async () => {
      const a = await newUser();
      const b = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      const id = (await logMeal(a, egg.fdc_id, 100)).rows[0].id;
      expect((await q(b.actor, "select * from meal_logs")).rows).toHaveLength(0);
      await expect(q(b.actor, "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, current_date, 'lunch', $2, 100)", [a.id, egg.fdc_id])).rejects.toThrow(DENIED);
      expect((await q(b.actor, "update meal_logs set grams = 1 where id = $1", [id])).affectedRows).toBe(0);
      expect((await q(b.actor, "delete from meal_logs where id = $1", [id])).affectedRows).toBe(0);
      expect((await q(a.actor, "delete from meal_logs where id = $1", [id])).affectedRows).toBe(1);
    });

    it("rejects dates far from today and caps entries per day (as the user, not admin)", async () => {
      const u = await newUser();
      const egg = await foodByName("Egg, whole, raw, fresh");
      await expect(logMeal(u, egg.fdc_id, 100, { day: await dayOffset(u, 5) })).rejects.toThrow(/out of range/);
      await expect(logMeal(u, egg.fdc_id, 100, { day: await dayOffset(u, -400) })).rejects.toThrow(/out of range/);
      await logMeal(u, egg.fdc_id, 100, { day: await dayOffset(u, -30) }); // backfilling a month is fine
      const day = await dayOffset(u, -1);
      for (let i = 0; i < 100; i++) await logMeal(u, egg.fdc_id, 10, { day });
      await expect(logMeal(u, egg.fdc_id, 10, { day })).rejects.toThrow(/daily limit/);
    }, 60_000);
  });

  describe("meal photos (stored, never analyzed)", () => {
    const insertPhoto = async (u: U, path: string, extra: { day?: string } = {}) =>
      q(u.actor, "insert into meal_photos (user_id, day, storage_path) values ($1, $2, $3)", [u.id, extra.day ?? (await today(u)), path]);

    it("accepts only paths inside the owner's own meals folder", async () => {
      const a = await newUser();
      const b = await newUser();
      await insertPhoto(a, `${a.id}/meals/lunch-1.jpg`);
      for (const bad of [`${b.id}/meals/x.jpg`, `${a.id}/x.jpg`, `${a.id}/meals/../${b.id}/x.jpg`, `${a.id}/meals/a/b.jpg`, `meals/${a.id}.jpg`, `${a.id}/meals/`]) {
        await expect(insertPhoto(a, bad), bad).rejects.toThrow(/check|row-level/i);
      }
      await expect(insertPhoto(a, `${a.id}/meals/lunch-1.jpg`)).rejects.toThrow(/unique|duplicate/i);
    });

    it("is private, caption-editable only, and rate-limited", async () => {
      const a = await newUser();
      const b = await newUser();
      await insertPhoto(a, `${a.id}/meals/p.jpg`);
      expect((await q(b.actor, "select * from meal_photos")).rows).toHaveLength(0);
      await expect(insertPhoto({ ...b }, `${a.id}/meals/q.jpg`)).rejects.toThrow(/check|row-level/i);
      await q(a.actor, "update meal_photos set caption = 'oats' where user_id = $1", [a.id]);
      await expect(q(a.actor, "update meal_photos set storage_path = $2 where user_id = $1", [a.id, `${a.id}/meals/z.jpg`])).rejects.toThrow(DENIED);
      for (let i = 1; i < 20; i++) await insertPhoto(a, `${a.id}/meals/f${i}.jpg`);
      await expect(insertPhoto(a, `${a.id}/meals/over.jpg`)).rejects.toThrow(/daily limit/);
    });
  });

  describe("weight and body measurements", () => {
    it("log_weight upserts one row per day, bounds-checked, source not settable", async () => {
      const u = await newUser();
      const d = await today(u);
      await rpc(u.actor, "log_weight", d, 80.5);
      await rpc(u.actor, "log_weight", d, 79.9);
      const rows = (await q<{ weight_kg: string; source: string; created_at: string; updated_at: string }>(u.actor, "select * from weight_logs")).rows;
      expect(rows).toHaveLength(1);
      expect(Number(rows[0].weight_kg)).toBe(79.9);
      expect(rows[0].source).toBe("manual");
      expect(new Date(rows[0].updated_at).getTime()).toBeGreaterThanOrEqual(new Date(rows[0].created_at).getTime());
      await expect(rpc(u.actor, "log_weight", d, 19)).rejects.toThrow(/check/i);
      await expect(rpc(u.actor, "log_weight", d, 501)).rejects.toThrow(/check/i);
      await expect(rpc(u.actor, "log_weight", await dayOffset(u, 3), 80)).rejects.toThrow(/out of range/);
      await expect(q(u.actor, "insert into weight_logs (user_id, day, weight_kg, source) values ($1, current_date - 1, 80, 'manual')", [u.id])).rejects.toThrow(DENIED);
      await expect(q(u.actor, "update weight_logs set weight_kg = 50")).rejects.toThrow(DENIED);
    });

    it("weight is private and cannot be written for someone else", async () => {
      const a = await newUser();
      const b = await newUser();
      const d = await today(a);
      await rpc(a.actor, "log_weight", d, 70);
      await rpc(b.actor, "log_weight", d, 90); // writes B's own row, never A's
      expect(Number((await q<{ weight_kg: string }>(a.actor, "select weight_kg from weight_logs")).rows[0].weight_kg)).toBe(70);
      expect((await q(b.actor, "delete from weight_logs where user_id = $1", [a.id])).affectedRows).toBe(0);
      await expect(rpc(anon, "log_weight", d, 70)).rejects.toThrow(DENIED);
      await expect(q(anon, "select * from weight_logs")).rejects.toThrow(DENIED);
    });

    it("measurements: at least one value, replace-on-upsert, bounded", async () => {
      const u = await newUser();
      const d = await today(u);
      await expect(rpc(u.actor, "log_measurements", d)).rejects.toThrow(/check/i);
      await rpc(u.actor, "log_measurements", d, 82.5, 100, null, null, null, null);
      await rpc(u.actor, "log_measurements", d, null, null, 95, 33.5, null, null); // replaces the day's set
      const row = (await q<{ waist_cm: string | null; hips_cm: string; arm_cm: string }>(u.actor, "select * from body_measurements")).rows;
      expect(row).toHaveLength(1);
      expect(row[0].waist_cm).toBeNull();
      expect(Number(row[0].hips_cm)).toBe(95);
      await expect(rpc(u.actor, "log_measurements", d, 4)).rejects.toThrow(/check/i);
      await expect(rpc(u.actor, "log_measurements", d, 301)).rejects.toThrow(/check/i);
      await expect(q(u.actor, "insert into body_measurements (user_id, day, waist_cm) values ($1, current_date - 2, 80)", [u.id])).rejects.toThrow(DENIED);
    });
  });

  describe("workouts and XP", () => {
    const log = (u: U, kind: string, title: string, min: number, notes: string | null = null, day: string | null = null) =>
      rpc<{ workout_id: string; xp_awarded: number; day: string }>(u.actor, "log_workout", kind, title, min, notes, day);

    it("awards XP once per qualifying workout, up to the rolling cap", async () => {
      const u = await newUser();
      expect((await log(u, "strength", "Push day", 45)).xp_awarded).toBe(20);
      expect((await log(u, "cardio", "Run", 30)).xp_awarded).toBe(20);
      const third = await log(u, "cardio", "Walk", 30);
      expect(third.xp_awarded).toBe(0); // cap (40 per 24h) reached, still recorded
      expect(third.workout_id).toBeTruthy();
      expect(await totalXp(u)).toBe(40);
      expect((await q(u.actor, "select * from workouts")).rows).toHaveLength(3);
    });

    it("short and back-dated workouts are recorded but earn nothing", async () => {
      const u = await newUser();
      expect((await log(u, "other", "Stretch", 5)).xp_awarded).toBe(0);
      expect((await log(u, "sport", "Tennis", 60, null, await dayOffset(u, -3))).xp_awarded).toBe(0);
      expect(await totalXp(u)).toBe(0);
    });

    it("validates dates, kind, title, duration and the per-day limit", async () => {
      const u = await newUser();
      await expect(log(u, "cardio", "x", 30, null, await dayOffset(u, 1))).rejects.toThrow(/out of range/);
      await expect(log(u, "cardio", "x", 30, null, await dayOffset(u, -31))).rejects.toThrow(/out of range/);
      await expect(log(u, "yoga", "x", 30)).rejects.toThrow(/check/i);
      await expect(log(u, "cardio", "", 30)).rejects.toThrow(/check/i);
      await expect(log(u, "cardio", "x", 0)).rejects.toThrow(/check/i);
      await expect(log(u, "cardio", "x", 601)).rejects.toThrow(/check/i);
      await expect(log(u, "cardio", "x", 30, "n".repeat(501))).rejects.toThrow(/check/i);
      for (let i = 0; i < 10; i++) await log(u, "other", `w${i}`, 5, null, await dayOffset(u, -2));
      await expect(log(u, "other", "eleventh", 5, null, await dayOffset(u, -2))).rejects.toThrow(/daily limit/);
    });

    it("deleting a workout removes its XP; log/delete loops stay bounded", async () => {
      const u = await newUser();
      const w = await log(u, "strength", "Legs", 40);
      expect(await totalXp(u)).toBe(20);
      await q(u.actor, "delete from workouts where id = $1", [w.workout_id]);
      expect(await totalXp(u)).toBe(0);
      for (let i = 0; i < 12; i++) {
        const x = await log(u, "strength", `loop${i}`, 40);
        if (i % 2 === 0) await q(u.actor, "delete from workouts where id = $1", [x.workout_id]);
      }
      expect(await totalXp(u)).toBeLessThanOrEqual(40);
    });

    it("clients cannot insert workouts or XP directly; other users cannot touch them", async () => {
      const a = await newUser();
      const b = await newUser();
      await expect(q(a.actor, "insert into workouts (user_id, day, kind, title, duration_min) values ($1, current_date, 'cardio', 'x', 30)", [a.id])).rejects.toThrow(DENIED);
      await expect(q(a.actor, "insert into xp_events (user_id, amount, source) values ($1, 20, 'workout')", [a.id])).rejects.toThrow(DENIED);
      const w = await log(a, "cardio", "Run", 30);
      expect((await q(b.actor, "select * from workouts")).rows).toHaveLength(0);
      expect((await q(b.actor, "delete from workouts where id = $1", [w.workout_id])).affectedRows).toBe(0);
      expect(await totalXp(a)).toBe(20);
      await expect(rpc(anon, "log_workout", "cardio", "x", 30)).rejects.toThrow(DENIED);
    });
  });

  describe("regression after replacing award_xp", () => {
    it("habits and goals still award XP; award_xp stays uncallable", async () => {
      const u = await newUser();
      const h = (await q<{ id: string }>(u.actor, "insert into habits (user_id, title) values ($1, 'Read') returning id", [u.id])).rows[0].id;
      const g = (await q<{ id: string }>(u.actor, "insert into goals (user_id, title) values ($1, 'Goal') returning id", [u.id])).rows[0].id;
      expect(await rpc(u.actor, "complete_habit", h)).toMatchObject({ xp_awarded: 10 });
      expect(await rpc(u.actor, "complete_goal", g)).toMatchObject({ xp_awarded: 50 });
      expect(await totalXp(u)).toBe(60);
      await expect(rpc(u.actor, "award_xp", u.id, "goal")).rejects.toThrow(DENIED);
      await expect(rpc(anon, "award_xp", u.id, "goal")).rejects.toThrow(DENIED);
      const sigs = await q<{ args: string }>(admin, "select pg_get_function_identity_arguments(oid) args from pg_proc where proname = 'award_xp' and pronamespace = 'public'::regnamespace");
      expect(sigs.rows).toHaveLength(1); // no leftover overload
    });
  });

  it("every new table has RLS enabled; calorie goal is user-editable only within range", async () => {
    const r = await q<{ relname: string; relrowsecurity: boolean }>(
      admin, "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'");
    expect(r.rows.map((t) => t.relname)).toEqual(expect.arrayContaining(["foods", "meal_logs", "meal_photos", "weight_logs", "body_measurements", "workouts"]));
    for (const t of r.rows) expect(t.relrowsecurity, t.relname).toBe(true);
    const u = await newUser();
    await q(u.actor, "update profiles set daily_calorie_goal = 2200 where id = $1", [u.id]);
    await expect(q(u.actor, "update profiles set daily_calorie_goal = 100 where id = $1", [u.id])).rejects.toThrow(/check/i);
  });
});
