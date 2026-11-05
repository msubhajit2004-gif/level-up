import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import type { Habit } from "./types";
import type { XpResult } from "./xp";

export async function fetchHabits(supabase: SupabaseClient, userId: string, includeArchived = false): Promise<Habit[]> {
  let q = supabase.from("habits").select("*").eq("user_id", userId).order("created_at");
  if (!includeArchived) q = q.is("archived_at", null);
  return (unwrap(await q) ?? []) as Habit[];
}

export async function createHabit(supabase: SupabaseClient, userId: string, title: string): Promise<void> {
  unwrap(await supabase.from("habits").insert({ user_id: userId, title: title.trim() }));
}

export async function renameHabit(supabase: SupabaseClient, id: string, title: string): Promise<void> {
  unwrap(await supabase.from("habits").update({ title: title.trim() }).eq("id", id));
}

export async function archiveHabit(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("habits").update({ archived_at: new Date().toISOString() }).eq("id", id));
}

/** Completion and XP are decided server-side; the result says what was awarded. */
export async function completeHabit(supabase: SupabaseClient, habitId: string): Promise<XpResult> {
  return unwrap(await supabase.rpc("complete_habit", { p_habit_id: habitId })) as XpResult;
}

export async function uncompleteHabit(supabase: SupabaseClient, habitId: string): Promise<void> {
  unwrap(await supabase.rpc("uncomplete_habit", { p_habit_id: habitId }));
}
