import type { Food } from "@levelup/shared";

/**
 * The Anuvaad Indian Nutrient Database (INDB 2024.11), bundled with the app so it works offline. See scripts/build-indian-foods.py.
 * Rows carry the same per-100 g fields as every other food, plus an optional household serving and a few extra nutrients.
 * Calories and macros for a portion are always calculated from these per-100 g values (never typed in by anyone, never from an AI).
 */
export const INDIAN_ID_MIN = 9_000_000;
export const INDIAN_SOURCE = "Anuvaad INDB 2024.11";
export const isIndianFood = (id: number) => id >= INDIAN_ID_MIN;

export interface Serving {
  unit: string;
  grams: number;
}
export interface FoodExtras {
  freeSugarG: number | null;
  sodiumMg: number | null;
  calciumMg: number | null;
  ironMg: number | null;
  potassiumMg: number | null;
  cholesterolMg: number | null;
  vitaminCMg: number | null;
}
export interface IndianFood extends Food {
  serving: Serving | null;
  extras: FoodExtras;
}

type Row = (string | number | null)[];
let cache: Promise<IndianFood[]> | null = null;

/** Loaded on first use so it never weighs on pages that do not need food data. */
export function loadIndianFoods(): Promise<IndianFood[]> {
  cache ??= import("../demo/indian-foods.json").then((m) =>
    (m.default as unknown as Row[]).map(
      (r): IndianFood => ({
        fdc_id: r[0] as number,
        description: r[1] as string,
        category: r[2] as string,
        kcal_100g: r[3] as number,
        protein_100g: r[4] as number,
        carbs_100g: r[5] as number,
        fat_100g: r[6] as number,
        fiber_100g: r[7] as number | null,
        serving: r[8] != null && r[9] != null ? { unit: r[8] as string, grams: r[9] as number } : null,
        extras: {
          freeSugarG: r[10] as number | null,
          sodiumMg: r[11] as number | null,
          calciumMg: r[12] as number | null,
          ironMg: r[13] as number | null,
          potassiumMg: r[14] as number | null,
          cholesterolMg: r[15] as number | null,
          vitaminCMg: r[16] as number | null,
        },
      }),
    ),
  );
  return cache;
}

/** Details for one food id (a household serving and extra nutrients), or null for foods that are not from this database. */
export async function indianDetails(id: number): Promise<IndianFood | null> {
  if (!isIndianFood(id)) return null;
  return (await loadIndianFoods()).find((f) => f.fdc_id === id) ?? null;
}

export async function indianCategories(): Promise<{ name: string; count: number }[]> {
  const counts = new Map<string, number>();
  for (const f of await loadIndianFoods()) counts.set(f.category ?? "Other", (counts.get(f.category ?? "Other") ?? 0) + 1);
  // "Other" is always last.
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => (a.name === "Other" ? 1 : b.name === "Other" ? -1 : a.name.localeCompare(b.name)));
}

const words = (q: string) => q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 8);

/**
 * Food search. Only INDB foods are ever returned. Every word must prefix-match a word of the name; a first-word match ranks above a
 * later one, an exact word above a prefix, then shorter names first.
 */
export async function searchIndianFoods(query: string, limit = 25): Promise<IndianFood[]> {
  const ws = words(query);
  if (ws.length === 0) return [];
  const hits: { f: IndianFood; score: number }[] = [];
  for (const f of await loadIndianFoods()) {
    const dw = f.description.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (!ws.every((w) => dw.some((d) => d.startsWith(w)))) continue;
    hits.push({ f, score: ws.reduce((s, w) => s + (dw[0] === w ? 3 : dw.includes(w) ? 1 : 0), 0) });
  }
  hits.sort((a, b) => b.score - a.score || a.f.description.length - b.f.description.length || a.f.fdc_id - b.f.fdc_id);
  return hits.slice(0, Math.min(Math.max(limit || 25, 1), 50)).map((h) => h.f);
}

/** Browse a category (optionally narrowed by a few letters), shortest names first. */
export async function browseIndianCategory(category: string, query: string, limit = 50): Promise<IndianFood[]> {
  const ws = words(query);
  return (await loadIndianFoods())
    .filter((f) => f.category === category)
    .filter((f) => {
      const dw = f.description.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      return ws.every((w) => dw.some((d) => d.startsWith(w)));
    })
    .sort((a, b) => a.description.length - b.description.length || a.description.localeCompare(b.description))
    .slice(0, limit);
}
