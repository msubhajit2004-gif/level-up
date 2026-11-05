import type { Food, MealType, NutritionTotals } from "./types";

export const MEAL_TYPES: readonly MealType[] = ["breakfast", "lunch", "dinner", "snack"];

export const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snacks",
};

const round1 = (x: number) => Math.round((x + Number.EPSILON * Math.abs(x)) * 10) / 10;

/**
 * Preview of what the database will store for `grams` of `food` (same formula as the snapshot trigger).
 * It is only a preview shown before adding; totals always sum the stored values the database returns.
 */
export function scaleNutrition(food: Pick<Food, "kcal_100g" | "protein_100g" | "carbs_100g" | "fat_100g">, grams: number) {
  const f = grams / 100;
  return {
    kcal: round1(food.kcal_100g * f),
    protein_g: round1(food.protein_100g * f),
    carbs_g: round1(food.carbs_100g * f),
    fat_g: round1(food.fat_100g * f),
  };
}

export function sumNutrition(logs: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }[]): NutritionTotals {
  const t = logs.reduce(
    (a, l) => ({ kcal: a.kcal + Number(l.kcal), protein_g: a.protein_g + Number(l.protein_g), carbs_g: a.carbs_g + Number(l.carbs_g), fat_g: a.fat_g + Number(l.fat_g) }),
    { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
  return { kcal: round1(t.kcal), protein_g: round1(t.protein_g), carbs_g: round1(t.carbs_g), fat_g: round1(t.fat_g), entries: logs.length };
}

export const EMPTY_NUTRITION: NutritionTotals = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, entries: 0 };

/** 0..1 progress toward a calorie goal (capped); 0 when there is no goal. */
export function calorieProgress(kcal: number, goal: number | null): number {
  if (!goal || goal <= 0) return 0;
  return Math.min(1, kcal / goal);
}

/** Share of logged energy from each macro (4/4/9 kcal per g), for display only. Null when nothing logged. */
export function macroEnergyShare(t: Pick<NutritionTotals, "protein_g" | "carbs_g" | "fat_g">) {
  const p = t.protein_g * 4;
  const c = t.carbs_g * 4;
  const f = t.fat_g * 9;
  const total = p + c + f;
  if (total <= 0) return null;
  return { protein: p / total, carbs: c / total, fat: f / total };
}
