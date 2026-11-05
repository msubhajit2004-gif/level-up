import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages, unwrap } from "./api-utils";
import { countMilestones } from "./body-api";
import { buildDashboardData } from "./dashboard";
import { addDays, daysEndingAt } from "./dates";
import { todayInTimeZone } from "./timezone";
import type { BodyGoal, DashboardData, Goal, Habit, HabitCompletion, Profile } from "./types";

/** How far back habit completions are loaded for streaks. */
const STREAK_WINDOW_DAYS = 400;

export async function fetchDashboard(supabase: SupabaseClient, userId: string): Promise<DashboardData> {
  const profile = unwrap(await supabase.from("profiles").select("*").eq("id", userId).maybeSingle()) as Profile | null;
  // "Today" is the user's stored timezone, the same one the server uses when awarding XP.
  const today = todayInTimeZone(profile?.timezone ?? "UTC");
  const weekStart = daysEndingAt(today, 7)[0];
  const since = addDays(today, -STREAK_WINDOW_DAYS);

  const [totalXp, activeGoals, completedGoals, habits, completions, steps, meals, weight, body] = await Promise.all([
    supabase.rpc("get_total_xp"),
    // Active goals are capped at 50 server-side, so this is never truncated. Completed goals grow without
    // bound, so they are counted on the server instead of fetched (a plain select stops at 1000 rows).
    supabase.from("goals").select("*").eq("user_id", userId).is("completed_at", null).order("created_at", { ascending: false }),
    supabase.from("goals").select("id", { count: "exact", head: true }).eq("user_id", userId).not("completed_at", "is", null),
    supabase.from("habits").select("*").eq("user_id", userId).is("archived_at", null).order("created_at"),
    fetchAllPages<HabitCompletion>((from, to) =>
      supabase
        .from("habit_completions")
        .select("habit_id, day")
        .gte("day", since)
        .order("day", { ascending: false })
        .order("habit_id")
        .range(from, to),
    ),
    supabase.from("daily_steps").select("day, steps, source").eq("user_id", userId).gte("day", weekStart),
    // At most 100 rows per day (enforced by the database), so this is never truncated.
    supabase.from("meal_logs").select("kcal, protein_g, carbs_g, fat_g").eq("user_id", userId).eq("day", today),
    supabase.from("weight_logs").select("day, weight_kg").eq("user_id", userId).order("day", { ascending: false }).limit(1).maybeSingle(),
    // BODY LEVEL: only the active goal and its unlocked-milestone count; independent of XP.
    supabase.from("body_goals").select("*").eq("user_id", userId).is("archived_at", null).maybeSingle(),
  ]);

  if (completedGoals.error) throw new Error(completedGoals.error.message);
  const bodyGoal = unwrap(body) as BodyGoal | null;
  const unlockedMilestones = bodyGoal ? await countMilestones(supabase, bodyGoal.id) : 0;

  return buildDashboardData({
    profile,
    today,
    totalXp: Number(unwrap(totalXp)),
    activeGoals: (unwrap(activeGoals) ?? []) as Goal[],
    completedGoalsCount: completedGoals.count ?? 0,
    habits: (unwrap(habits) ?? []) as Habit[],
    completions,
    stepRows: (unwrap(steps) ?? []) as { day: string; steps: number; source: "manual" | "health_connect" }[],
    mealRows: (unwrap(meals) ?? []) as { kcal: number; protein_g: number; carbs_g: number; fat_g: number }[],
    latestWeight: unwrap(weight) as { day: string; weight_kg: number } | null,
    bodyGoal,
    unlockedMilestones,
  });
}

/**
 * Manual steps for one of the last 7 local days. The server refuses days that Health Connect has already filled,
 * because measured data always wins over typed data.
 */
export async function logTodaySteps(supabase: SupabaseClient, steps: number, day: string) {
  const { error } = await supabase.rpc("log_steps_manual", { p_day: day, p_steps: steps });
  if (error) throw new Error(error.message);
}

/** Writes a batch of Health Connect days (see buildSyncBatch). Returns how many days were written. */
export async function syncHealthSteps(supabase: SupabaseClient, days: string[], steps: number[]): Promise<number> {
  if (days.length === 0) return 0;
  const { data, error } = await supabase.rpc("sync_health_steps", { p_days: days, p_steps: steps });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function updateStepGoal(supabase: SupabaseClient, userId: string, goal: number) {
  const { error } = await supabase.from("profiles").update({ daily_step_goal: goal }).eq("id", userId);
  if (error) throw new Error(error.message);
}
