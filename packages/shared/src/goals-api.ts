import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages, unwrap } from "./api-utils";
import type { Goal } from "./types";
import type { XpResult } from "./xp";

export async function fetchGoals(supabase: SupabaseClient, userId: string): Promise<Goal[]> {
  return fetchAllPages<Goal>((from, to) =>
    supabase
      .from("goals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export async function createGoal(
  supabase: SupabaseClient,
  userId: string,
  title: string,
  targetDate: string | null,
): Promise<void> {
  unwrap(await supabase.from("goals").insert({ user_id: userId, title: title.trim(), target_date: targetDate || null }));
}

export async function deleteGoal(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("goals").delete().eq("id", id));
}

/** Completion and XP are decided server-side; the result says what was awarded. */
export async function completeGoal(supabase: SupabaseClient, goalId: string): Promise<XpResult> {
  return unwrap(await supabase.rpc("complete_goal", { p_goal_id: goalId })) as XpResult;
}
