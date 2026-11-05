import type { Food } from "@levelup/shared";
import { loadIndianFoods, searchIndianFoods, type IndianFood } from "@/lib/indianFoods";

let cache: Promise<Food[]> | null = null;
let usdaCache: Promise<Food[]> | null = null;

/** The USDA entries. NOT searchable: kept only so meals logged earlier keep their food names and nutrition. */
export function loadUsdaFoods(): Promise<Food[]> {
  usdaCache ??= import("./foods.json").then((m) =>
    (m.default as unknown as (string | number | null)[][]).map(
      (r) =>
        ({
          fdc_id: r[0] as number,
          description: r[1] as string,
          category: (r[2] as string) || null,
          kcal_100g: r[3] as number,
          protein_100g: r[4] as number,
          carbs_100g: r[5] as number,
          fat_100g: r[6] as number,
          fiber_100g: r[7] as number | null,
        }) satisfies Food,
    ),
  );
  return usdaCache;
}

/** Every food row the demo can look up by id (INDB for new meals, plus the older entries history points at). */
export function loadFoods(): Promise<Food[]> {
  cache ??= Promise.all([loadIndianFoods(), loadUsdaFoods()]).then(([indian, usda]) => [...indian.map(stripExtras), ...usda]);
  return cache;
}
const stripExtras = ({ serving: _s, extras: _e, ...food }: IndianFood): Food => food;

/** The demo's stand-in for the search RPC: INDB foods only. */
export const searchFoodsDemo = (query: string, limit: number): Promise<Food[]> => searchIndianFoods(query, limit);
