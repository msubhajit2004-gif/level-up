import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as, createDb, signUp, type Actor } from "./harness";

/**
 * The Indian Nutrient Databank seed (supabase/seed/foods-indian) on the real migrations. It is data only: no schema change.
 * These tests prove that, once the seed has been run, a real database behaves exactly like the app's bundled demo data.
 */
const ROOT = join(import.meta.dirname, "..", "..");
const INDIAN_SEED = "seed/foods-indian/001_indian_foods.sql";
const USDA_DIR = join(import.meta.dirname, "..", "seed", "foods");
const usda = JSON.parse(readFileSync(join(USDA_DIR, "manifest.json"), "utf8")) as { foods: number; files: string[] };
const MIGRATIONS = [
  "0001_init.sql", "0002_security_hardening.sql", "0003_habits_goals_xp.sql", "0004_fitness_nutrition.sql",
  "0005_body_vision.sql", "0006_academics_lifestyle.sql", "0007_health_steps.sql", "0008_gamification_analytics.sql",
];
// [id, name, category, kcal, protein, carbs, fat, fiber, servingUnit, servingG, ...extras] - the file the app bundles.
const bundled = JSON.parse(readFileSync(join(ROOT, "apps/web/src/demo/indian-foods.json"), "utf8")) as [number, string, string, number, number, number, number, number | null][];

describe("INDB seed on a real database (0001-0008 + USDA seed + INDB seed)", () => {
  let db: PGlite;
  let n = 0;
  const admin: Actor = { kind: "admin" };
  const q = <T = Record<string, unknown>>(actor: Actor, sql: string, params: unknown[] = []) => as<T>(db, actor, sql, params);
  const count = async (where = "true") => Number((await q<{ c: string }>(admin, `select count(*)::text c from foods where ${where}`)).rows[0].c);
  const newUser = async () => {
    const id = await signUp(db, `indb${n++}@example.com`, { display_name: "T" });
    return { id, actor: { kind: "user", id } as Actor };
  };

  beforeAll(async () => {
    // Order matches the README: USDA first (already imported in a real project), the INDB seed after it.
    db = await createDb([...MIGRATIONS, ...usda.files.map((f) => `seed/foods/${f}`), INDIAN_SEED]);
  }, 90_000);
  afterAll(() => db.close());

  it("adds exactly the 1,014 INDB foods next to the existing USDA rows without touching them", async () => {
    expect(await count("fdc_id >= 9000000")).toBe(1014);
    expect(await count("fdc_id < 9000000")).toBe(usda.foods);
    expect(await count("fdc_id >= 9000000 and source = 'Anuvaad INDB 2024.11'")).toBe(1014);
    expect(await count("fdc_id < 9000000 and source = 'Anuvaad INDB 2024.11'")).toBe(0);
  });

  it("stores the same per-100 g values the app bundles, for every food", async () => {
    const rows = (await q<{ fdc_id: string; description: string; category: string; kcal_100g: string; protein_100g: string; carbs_100g: string; fat_100g: string; fiber_100g: string | null }>(
      admin, "select fdc_id::text, description, category, kcal_100g::text, protein_100g::text, carbs_100g::text, fat_100g::text, fiber_100g::text from foods where fdc_id >= 9000000 order by fdc_id")).rows;
    expect(rows).toHaveLength(bundled.length);
    const sorted = [...bundled].sort((a, b) => a[0] - b[0]);
    rows.forEach((r, i) => {
      const [id, name, cat, kcal, p, c, f, fib] = sorted[i];
      expect(Number(r.fdc_id)).toBe(id);
      expect(r.description).toBe(name);
      expect(r.category).toBe(cat);
      expect(Number(r.kcal_100g)).toBeCloseTo(kcal, 2);
      expect(Number(r.protein_100g)).toBeCloseTo(p, 2);
      expect(Number(r.carbs_100g)).toBeCloseTo(c, 2);
      expect(Number(r.fat_100g)).toBeCloseTo(f, 2);
      expect(r.fiber_100g == null ? null : Number(r.fiber_100g)).toBe(fib == null ? null : Number(fib.toFixed(2)));
    });
  });

  it("re-running the seed is safe: nothing is duplicated and existing rows are left alone", async () => {
    await q(admin, "update foods set description = description || ' (kept)' where fdc_id = (select min(fdc_id) from foods where fdc_id >= 9000000)");
    await db.exec(readFileSync(join(import.meta.dirname, "..", INDIAN_SEED), "utf8"));
    expect(await count("fdc_id >= 9000000")).toBe(1014);
    expect(await count("description like '% (kept)'")).toBe(1); // do nothing, not overwrite
    await q(admin, "update foods set description = replace(description, ' (kept)', '') where description like '% (kept)'"); // restore for the tests below
  });

  it("is data only: no DDL, no deletes, no updates", () => {
    const sql = readFileSync(join(import.meta.dirname, "..", INDIAN_SEED), "utf8").replace(/^--.*$/gm, "").replace(/'(?:[^']|'')*'/g, "''"); // comments and food names (quoted text) are not statements
    expect(sql).not.toMatch(/\b(create|alter|drop|truncate|delete|update|grant|revoke)\b/i);
    expect(sql.match(/\binsert into\b/gi)).toHaveLength(1);
  });

  it("logging an INDB food stores the exact grams and snapshots calories and macros from the per-100 g values", async () => {
    const u = await newUser();
    const tea = (await q<{ fdc_id: string; kcal_100g: string; protein_100g: string; carbs_100g: string; fat_100g: string }>(
      u.actor, "select fdc_id::text, kcal_100g::text, protein_100g::text, carbs_100g::text, fat_100g::text from foods where description = 'Hot tea (Garam Chai)'")).rows[0];
    const ins = await q<{ grams: string; kcal: string; protein_g: string; carbs_g: string; fat_g: string }>(
      u.actor,
      "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, (now() at time zone 'UTC')::date, 'snack', $2, $3) returning grams::text, kcal::text, protein_g::text, carbs_g::text, fat_g::text",
      [u.id, tea.fdc_id, 212.5]);
    const r = ins.rows[0];
    expect(Number(r.grams)).toBe(212.5);
    expect(Number(r.kcal)).toBeCloseTo(Math.round(Number(tea.kcal_100g) * 2.125 * 10) / 10, 1);
    expect(Number(r.protein_g)).toBeCloseTo(Math.round(Number(tea.protein_100g) * 2.125 * 10) / 10, 1);
    expect(Number(r.carbs_g)).toBeCloseTo(Math.round(Number(tea.carbs_100g) * 2.125 * 10) / 10, 1);
    expect(Number(r.fat_g)).toBeCloseTo(Math.round(Number(tea.fat_100g) * 2.125 * 10) / 10, 1);
  });

  it("editing the amount re-snapshots; the client cannot write nutrition numbers itself", async () => {
    const u = await newUser();
    const id = (await q<{ fdc_id: string }>(u.actor, "select fdc_id::text from foods where fdc_id >= 9000000 order by fdc_id limit 1")).rows[0].fdc_id;
    const day = "(now() at time zone 'UTC')::date";
    const per100 = Number((await q<{ k: string }>(u.actor, "select kcal_100g::text k from foods where fdc_id = $1", [id])).rows[0].k);
    const row = (await q<{ id: string; kcal: string }>(u.actor, `insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, ${day}, 'lunch', $2, 100) returning id, kcal::text`, [u.id, id])).rows[0];
    expect(Number(row.kcal)).toBeCloseTo(per100, 1);
    const doubled = (await q<{ kcal: string }>(u.actor, "update meal_logs set grams = 200 where id = $1 returning kcal::text", [row.id])).rows[0];
    expect(Number(doubled.kcal)).toBeCloseTo(per100 * 2, 1); // from the food's value, not from the earlier rounded kcal
    await expect(q(u.actor, `insert into meal_logs (user_id, day, meal_type, food_id, grams, kcal) values ($1, ${day}, 'lunch', $2, 100, 1)`, [u.id, id])).rejects.toThrow(/permission denied/i);
    await expect(q(u.actor, `insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, ${day}, 'lunch', $2, 5000.1)`, [u.id, id])).rejects.toThrow();
    await expect(q(u.actor, `insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, ${day}, 'lunch', 9999999, 100)`, [u.id])).rejects.toThrow(/unknown food|foreign key/i);
  });

  it("a user's older USDA log keeps working and is unaffected by the INDB rows", async () => {
    const u = await newUser();
    const usdaId = (await q<{ fdc_id: string }>(u.actor, "select fdc_id::text from foods where fdc_id < 9000000 order by fdc_id limit 1")).rows[0].fdc_id;
    const r = await q<{ food_id: string }>(
      u.actor, "insert into meal_logs (user_id, day, meal_type, food_id, grams) values ($1, (now() at time zone 'UTC')::date, 'dinner', $2, 150) returning food_id::text", [u.id, usdaId]);
    expect(r.rows[0].food_id).toBe(usdaId);
    expect(Number((await q<{ c: string }>(u.actor, "select count(*)::text c from meal_logs where user_id = $1", [u.id])).rows[0].c)).toBe(1);
  });

  it("the server search RPC also finds INDB foods once seeded, and anon users cannot read foods", async () => {
    const hits = await q<{ fdc_id: string; description: string }>(admin, "select fdc_id::text, description from public.search_foods('paneer', 50)");
    expect(hits.rows.some((h) => Number(h.fdc_id) >= 9000000 && /paneer/i.test(h.description))).toBe(true);
    await expect(q({ kind: "anon" }, "select * from foods limit 1")).rejects.toThrow(/permission denied/i);
  });
});
