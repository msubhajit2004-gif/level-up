import { computeStreak } from "./streak";
import { daysEndingAt } from "./dates";
import { bodyLevelInfo } from "./body";
import { sumNutrition } from "./nutrition";
import type { BodyGoal, DashboardData, Goal, Habit, HabitCompletion, Profile } from "./types";

/** Device-local date. Prefer `todayInTimeZone(profile.timezone)` for anything user-visible. */
export function todayISO(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function lastNDays(n: number, from: Date = new Date()): string[] {
  return daysEndingAt(todayISO(from), n);
}

export function stepProgress(steps: number | null, goal: number): number {
  if (steps == null || goal <= 0) return 0;
  return Math.min(1, steps / goal);
}

/** Builds DashboardData from raw query results. Pure so it can be unit tested. */
export function buildDashboardData(input: {
  profile: Profile | null;
  today: string;
  totalXp: number;
  /** Active (incomplete) goals only; completed ones are counted server-side. */
  activeGoals: Goal[];
  completedGoalsCount: number;
  habits: Habit[];
  completions: HabitCompletion[];
  stepRows: { day: string; steps: number; source?: "manual" | "health_connect" }[];
  /** Today's stored meal rows (nutrition values as returned by the database). */
  mealRows: { kcal: number; protein_g: number; carbs_g: number; fat_g: number }[];
  latestWeight: { day: string; weight_kg: number } | null;
  /** The active BODY goal and how many milestones it has unlocked (null when there is no active goal). */
  bodyGoal: BodyGoal | null;
  unlockedMilestones: number;
}): DashboardData {
  const { today } = input;
  const byDay = new Map(input.stepRows.map((r) => [r.day, r.steps]));
  const todayRow = input.stepRows.find((r) => r.day === today);

  const daysByHabit = new Map<string, string[]>();
  for (const c of input.completions) {
    const list = daysByHabit.get(c.habit_id);
    if (list) list.push(c.day);
    else daysByHabit.set(c.habit_id, [c.day]);
  }

  const habits = input.habits
    .filter((h) => !h.archived_at)
    .map((habit) => {
      const days = daysByHabit.get(habit.id) ?? [];
      return { habit, doneToday: days.includes(today), streak: computeStreak(days, today) };
    });

  return {
    profile: input.profile,
    today,
    totalXp: input.totalXp,
    habits,
    activeGoals: input.activeGoals,
    completedGoalsCount: input.completedGoalsCount,
    bodyLevel: input.bodyGoal ? bodyLevelInfo(input.bodyGoal, input.unlockedMilestones) : null,
    todayNutrition: sumNutrition(input.mealRows),
    latestWeight: input.latestWeight,
    todaySteps: byDay.has(today) ? byDay.get(today)! : null,
    todayStepsSource: todayRow ? (todayRow.source ?? "manual") : null,
    weekSteps: daysEndingAt(today, 7).map((day) => ({ day, steps: byDay.get(day) ?? 0 })),
  };
}
