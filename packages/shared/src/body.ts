import { addDays, isValidISODate } from "./dates";
import type { ActivityLevel, BodyGoal, BodyLevelInfo, BodyMilestone, BodyRules, Sex, WeighInStatus } from "./types";

// Everything here is an ESTIMATE for display. None of it is medical advice or a guarantee.

export const ACTIVITY_FACTORS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

export const ACTIVITY_LABELS: Record<ActivityLevel, string> = {
  sedentary: "Sedentary (little or no exercise)",
  light: "Light (exercise 1-3 days a week)",
  moderate: "Moderate (exercise 3-5 days a week)",
  active: "Active (hard exercise 6-7 days a week)",
  very_active: "Very active (physical job or twice-daily training)",
};

/** Rule of thumb: about 7,700 kcal per kg of body weight. Real results vary a lot between people. */
export const KCAL_PER_KG = 7700;
export const MIN_ADULT_AGE = 18;
export const MIN_HEALTHY_BMI = 18.5;
const MAX_WEEKLY_LOSS_PCT = 1; // of body weight per week
const MAX_WEEKLY_LOSS_KG = 1;
const INTAKE_FLOOR: Record<Sex, number> = { female: 1200, male: 1500 };

export function ageFromBirthYear(birthYear: number, today: string): number {
  return Number(today.slice(0, 4)) - birthYear;
}

/** Mifflin-St Jeor basal metabolic rate (kcal/day). */
export function bmr(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
}

export function tdee(bmrKcal: number, activity: ActivityLevel): number {
  return bmrKcal * ACTIVITY_FACTORS[activity];
}

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100;
  return weightKg / (m * m);
}

export function weightForBmi(targetBmi: number, heightCm: number): number {
  const m = heightCm / 100;
  return targetBmi * m * m;
}

export interface IntakeInput {
  sex: Sex;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: ActivityLevel;
  /** Desired loss per week, in kg. */
  weeklyLossKg: number;
  targetWeightKg?: number | null;
}

export type IntakeResult =
  | { eligible: false; reasons: string[] }
  | {
      eligible: true;
      bmr: number;
      tdee: number;
      /** Suggested daily intake (kcal), rounded to 10. */
      intake: number;
      /** The lowest intake the app will suggest for this person. */
      floor: number;
      /** Weekly loss actually implied by `intake` (may be below the request when limits apply). */
      achievedWeeklyLossKg: number;
      limits: string[];
    };

/**
 * Suggests a daily calorie intake for a chosen weekly loss. Guardrails: adults only, no suggestion when already
 * underweight or when the target would be underweight, loss capped at 1% of body weight (max 1 kg) per week, and
 * never below max(BMR, 1200 kcal for women / 1500 kcal for men).
 */
export function suggestIntake(i: IntakeInput): IntakeResult {
  const reasons: string[] = [];
  if (i.age < MIN_ADULT_AGE) reasons.push("Weight-loss calorie targets are only offered to adults.");
  if (bmi(i.weightKg, i.heightCm) < MIN_HEALTHY_BMI) reasons.push("Your BMI is already below 18.5, so no calorie deficit is suggested.");
  if (i.targetWeightKg != null && bmi(i.targetWeightKg, i.heightCm) < MIN_HEALTHY_BMI) {
    reasons.push(`That target would put your BMI below 18.5 (about ${weightForBmi(MIN_HEALTHY_BMI, i.heightCm).toFixed(1)} kg is the lowest healthy weight for your height).`);
  }
  if (!(i.weeklyLossKg > 0)) reasons.push("Choose a weekly loss above zero.");
  if (reasons.length) return { eligible: false, reasons };

  const limits: string[] = [];
  const base = bmr(i.sex, i.weightKg, i.heightCm, i.age);
  const maintenance = tdee(base, i.activity);

  const maxRate = Math.min(MAX_WEEKLY_LOSS_KG, (i.weightKg * MAX_WEEKLY_LOSS_PCT) / 100);
  let rate = i.weeklyLossKg;
  if (rate > maxRate) {
    rate = maxRate;
    limits.push(`Capped at ${maxRate.toFixed(2)} kg per week (1% of your body weight, at most 1 kg).`);
  }

  const floor = Math.max(base, INTAKE_FLOOR[i.sex]);
  let intake = maintenance - (rate * KCAL_PER_KG) / 7;
  if (intake < floor) {
    intake = floor;
    limits.push(`Raised to ${Math.round(floor / 10) * 10} kcal, the lowest this app will suggest for you.`);
  }
  const achieved = Math.max(0, ((maintenance - intake) * 7) / KCAL_PER_KG);
  if (achieved <= 0) limits.push("Your estimated maintenance is at or below the safe minimum, so no deficit is available.");

  return {
    eligible: true,
    bmr: Math.round(base),
    tdee: Math.round(maintenance),
    intake: Math.round(intake / 10) * 10,
    floor: Math.round(floor / 10) * 10,
    achievedWeeklyLossKg: Math.round(achieved * 100) / 100,
    limits,
  };
}

// ---------------------------------------------------------------- trend + projected dates

export interface WeighInPoint {
  day: string;
  kg: number;
}

export interface Trend {
  /** Fitted change in kg per week (negative = losing). */
  kgPerWeek: number;
  /** Standard error of that slope, in kg per week. */
  seKgPerWeek: number;
  /** Fitted weight at the most recent weigh-in. */
  fittedKg: number;
  n: number;
  spanDays: number;
  lastDay: string;
}

const MS_DAY = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(iso + "T00:00:00Z") / MS_DAY);
export const daysBetween = (a: string, b: string) => dayNumber(b) - dayNumber(a);

/** Least-squares trend of the last `windowDays` of weigh-ins. Needs enough points over enough days, else null. */
export function weightTrend(
  points: WeighInPoint[],
  today: string,
  opts: { windowDays?: number; minPoints?: number; minSpanDays?: number } = {},
): Trend | null {
  const { windowDays = 28, minPoints = 4, minSpanDays = 14 } = opts;
  const from = addDays(today, -(windowDays - 1));
  const pts = points
    .filter((p) => isValidISODate(p.day) && p.day >= from && p.day <= today && Number.isFinite(p.kg))
    .sort((a, b) => a.day.localeCompare(b.day));
  if (pts.length < minPoints) return null;
  const x0 = dayNumber(pts[0].day);
  const xs = pts.map((p) => dayNumber(p.day) - x0);
  const span = xs[xs.length - 1];
  if (span < minSpanDays) return null;

  const n = pts.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = pts.reduce((a, p) => a + p.kg, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const sxy = xs.reduce((a, x, i) => a + (x - mx) * (pts[i].kg - my), 0);
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const sse = pts.reduce((a, p, i) => a + (p.kg - (intercept + slope * xs[i])) ** 2, 0);
  const se = n > 2 ? Math.sqrt(sse / (n - 2) / sxx) : 0;

  return {
    kgPerWeek: slope * 7,
    seKgPerWeek: se * 7,
    fittedKg: intercept + slope * span,
    n,
    spanDays: span,
    lastDay: pts[n - 1].day,
  };
}

export type Projection =
  | { kind: "range"; earliest: string; expected: string; latest: string | null; weeksExpected: number }
  | { kind: "none"; reason: "no_trend" | "flat" | "wrong_direction" | "too_far" | "reached" };

const MAX_HORIZON_DAYS = 365 * 3;

/**
 * Projects when `targetKg` might be reached if the recent trend simply continued. Always a range: the quickest
 * date uses the slope one standard error steeper, the latest one standard error shallower (null = could be much
 * later or never). Returns "none" with a reason whenever a date would not be honest.
 */
export function projectFromTrend(trend: Trend | null, targetKg: number, today: string): Projection {
  if (!trend) return { kind: "none", reason: "no_trend" };
  const remaining = trend.fittedKg - targetKg; // >0 when the target is below the current weight
  const loss = remaining > 0;
  if (Math.abs(remaining) < 0.05) return { kind: "none", reason: "reached" };
  const speed = loss ? -trend.kgPerWeek : trend.kgPerWeek; // kg/week toward the target
  if (Math.abs(trend.kgPerWeek) < 0.05) return { kind: "none", reason: "flat" };
  if (speed <= 0) return { kind: "none", reason: "wrong_direction" };

  const need = Math.abs(remaining);
  const dateAt = (kgPerWeek: number) => addDays(today, Math.ceil((need / kgPerWeek) * 7));
  const expectedDays = Math.ceil((need / speed) * 7);
  if (expectedDays > MAX_HORIZON_DAYS) return { kind: "none", reason: "too_far" };

  const fast = speed + trend.seKgPerWeek;
  const slow = speed - trend.seKgPerWeek;
  const latestDays = slow > 0.02 ? Math.ceil((need / slow) * 7) : null;
  return {
    kind: "range",
    earliest: dateAt(fast),
    expected: dateAt(speed),
    latest: latestDays != null && latestDays <= MAX_HORIZON_DAYS ? addDays(today, latestDays) : null,
    weeksExpected: Math.round((need / speed) * 10) / 10,
  };
}

/** The date a steady weekly loss from the calculator would reach the target (a plan, not a prediction). */
export function planDate(currentKg: number, targetKg: number, weeklyKg: number, today: string): string | null {
  const need = Math.abs(currentKg - targetKg);
  if (!(weeklyKg > 0) || need < 0.05) return null;
  return addDays(today, Math.ceil((need / weeklyKg) * 7));
}

// ---------------------------------------------------------------- goal + level helpers

export function milestoneWeights(goal: Pick<BodyGoal, "start_weight_kg" | "target_weight_kg" | "step_kg" | "direction">) {
  const max = Math.floor(Math.abs(goal.target_weight_kg - goal.start_weight_kg) / goal.step_kg);
  const sign = goal.direction === "loss" ? -1 : 1;
  return Array.from({ length: max }, (_, i) => {
    const k = i + 1;
    return { k, weightKg: Math.round((goal.start_weight_kg + sign * k * goal.step_kg) * 100) / 100 };
  });
}

/** BODY LEVEL = 1 + unlocked milestones of the active goal. Independent of LIFE LEVEL / XP. */
export function bodyLevelInfo(goal: BodyGoal, unlocked: Pick<BodyMilestone, "k">[] | number): BodyLevelInfo {
  const count = typeof unlocked === "number" ? unlocked : unlocked.length;
  const all = milestoneWeights(goal);
  return {
    level: 1 + count,
    maxLevel: 1 + all.length,
    unlocked: count,
    goal,
    nextMilestoneKg: all[count]?.weightKg ?? null,
  };
}

export function nearestOnOrBefore<T extends { day: string }>(rows: T[], day: string): T | null {
  let best: T | null = null;
  for (const r of rows) if (r.day <= day && (!best || r.day > best.day)) best = r;
  return best;
}

export type MeasurementKey = "waist_cm" | "chest_cm" | "hips_cm" | "arm_cm" | "thigh_cm" | "neck_cm";
export const MEASUREMENT_KEYS: readonly MeasurementKey[] = ["waist_cm", "chest_cm", "hips_cm", "arm_cm", "thigh_cm", "neck_cm"];

/** after - before for every measurement present on both dates. */
export function measurementChanges(
  before: Partial<Record<MeasurementKey, number | null>> | null,
  after: Partial<Record<MeasurementKey, number | null>> | null,
) {
  const out: { key: MeasurementKey; before: number; after: number; change: number }[] = [];
  if (!before || !after) return out;
  for (const key of MEASUREMENT_KEYS) {
    const b = before[key];
    const a = after[key];
    if (b != null && a != null) out.push({ key, before: Number(b), after: Number(a), change: Math.round((Number(a) - Number(b)) * 10) / 10 });
  }
  return out;
}

// ---------------------------------------------------------------- explaining verification (rules come from the database)

export interface WeighInGuidance {
  tone: "good" | "wait" | "todo" | "muted";
  label: string;
  hint: string;
}

/** Turns the database's per-weigh-in status into guidance. The rules themselves are never re-implemented here. */
export function describeWeighInStatus(
  s: Pick<WeighInStatus, "status" | "day" | "confirm_after">,
  rules: Pick<BodyRules, "tolerance_kg" | "photo_window_hours">,
  formatDate: (iso: string) => string = (iso) => iso.slice(0, 10),
): WeighInGuidance {
  switch (s.status) {
    case "verified":
      return { tone: "good", label: "Verified", hint: "Counts toward your BODY LEVEL." };
    case "awaiting_confirmation":
      return {
        tone: "wait",
        label: "Waiting for a confirming weigh-in",
        hint: `On or after ${formatDate(s.confirm_after)}, log another weigh-in that is no more than ${rules.tolerance_kg} kg above this one (lower is fine).`,
      };
    case "needs_photo":
      return {
        tone: "todo",
        label: "Needs a body photo",
        hint: `Upload a body photo dated ${s.day} within ${rules.photo_window_hours} hours of logging this weigh-in.`,
      };
    case "backdated":
    default:
      return { tone: "muted", label: "Back-dated", hint: "Kept in your history, but entries logged for another day cannot verify progress." };
  }
}
