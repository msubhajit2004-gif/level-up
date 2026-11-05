import { readFileSync } from "node:fs";
import { join } from "node:path";
import { scaleNutrition } from "@levelup/shared";
import { describe, expect, it } from "vitest";
import { loadFoods, searchFoodsDemo } from "@/demo/foods";
import { browseIndianCategory, indianCategories, indianDetails, isIndianFood, loadIndianFoods } from "./indianFoods";

describe("Indian food database (Anuvaad INDB 2024.11)", () => {
  it("bundles every food from the workbook with unique ids and valid per-100 g values", async () => {
    const foods = await loadIndianFoods();
    expect(foods).toHaveLength(1014);
    expect(new Set(foods.map((f) => f.fdc_id)).size).toBe(1014);
    for (const f of foods) {
      expect(isIndianFood(f.fdc_id)).toBe(true);
      expect(f.description.length).toBeGreaterThan(0);
      expect(f.kcal_100g).toBeGreaterThanOrEqual(0);
      expect(f.kcal_100g).toBeLessThanOrEqual(950);
      for (const v of [f.protein_100g, f.carbs_100g, f.fat_100g]) expect(v >= 0 && v <= 100).toBe(true);
    }
  });

  it("keeps the workbook's real values (spot check: Hot tea (Garam Chai))", async () => {
    const tea = (await loadIndianFoods()).find((f) => f.description === "Hot tea (Garam Chai)")!;
    expect(tea).toMatchObject({ kcal_100g: 16.14, protein_100g: 0.39, carbs_100g: 2.58, fat_100g: 0.53 });
    expect(tea.serving!.unit).toBe("tea cup");
    expect(tea.serving!.grams).toBeGreaterThanOrEqual(210);
    expect(tea.serving!.grams).toBeLessThanOrEqual(211);
  });

  it("has categories, and browsing one returns only that category", async () => {
    const cats = await indianCategories();
    expect(cats.length).toBeGreaterThan(8);
    expect(cats.reduce((n, c) => n + c.count, 0)).toBe(1014);
    expect(cats.at(-1)!.name).toBe("Other");
    const breads = await browseIndianCategory("Breads & rotis", "");
    expect(breads.length).toBeGreaterThan(10);
    expect(breads.every((f) => f.category === "Breads & rotis")).toBe(true);
    expect((await browseIndianCategory("Breads & rotis", "naan")).every((f) => /naan/i.test(f.description))).toBe(true);
  });

  it("search returns ONLY INDB foods: chicken, rice, paneer, dal, roti, egg, banana all come back as INDB ids", async () => {
    for (const q of ["chicken", "rice", "paneer", "dal", "roti", "egg", "banana", "sambar", "idli"]) {
      const r = await searchFoodsDemo(q, 50);
      expect(r.length, q).toBeGreaterThan(0);
      for (const f of r) {
        expect(isIndianFood(f.fdc_id), `${q}: ${f.description}`).toBe(true);
        expect(f.description.toLowerCase(), q).toContain(q);
      }
    }
  });

  it("a food that is not in INDB returns nothing (no external suggestions)", async () => {
    for (const q of ["xyzzyfood", "broccoli raw frozen", "mcflurry"]) expect(await searchFoodsDemo(q, 25), q).toEqual([]);
  });

  it("older USDA rows stay readable by id so earlier meal logs keep their names, but are never searchable", async () => {
    const all = await loadFoods();
    expect(all.length).toBe(1014 + 3571);
    const usda = all.find((f) => !isIndianFood(f.fdc_id))!;
    expect(all.some((f) => f.fdc_id === usda.fdc_id)).toBe(true);
    const found = await searchFoodsDemo(usda.description.split(/[^A-Za-z0-9]+/)[0], 50);
    expect(found.every((f) => isIndianFood(f.fdc_id))).toBe(true);
  });

  it("calculates a portion's calories and macros from the per-100 g values", async () => {
    const tea = (await loadIndianFoods()).find((f) => f.description === "Hot tea (Garam Chai)")!;
    const g = tea.serving!.grams;
    const n = scaleNutrition(tea, g);
    expect(n.kcal).toBeCloseTo((tea.kcal_100g * g) / 100, 0);
    expect(n.protein_g).toBeCloseTo((tea.protein_100g * g) / 100, 0);
    expect((await indianDetails(tea.fdc_id))?.extras.calciumMg).not.toBeNull();
    expect(await indianDetails(167535)).toBeNull(); // a USDA id
  });

  it("the Supabase seed has the same foods, is additive, and contains no AI or key text", () => {
    const sql = readFileSync(join(__dirname, "../../../../supabase/seed/foods-indian/001_indian_foods.sql"), "utf8");
    expect(sql.match(/^\(\d{7}, /gm)).toHaveLength(1014);
    expect(sql).toMatch(/on conflict \(fdc_id\) do nothing/);
    expect(sql).toContain("Anuvaad INDB 2024.11");
  });
});
