import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import type { CareItem, JournalEntry, MoodLog, Routine, RoutineStep, SleepLog, WaterLog } from "./types";
import { escapeLike } from "./wellbeing";

// ---------------------------------------------------------------- sleep

/** The last 30 nights (the database only accepts the last 30 days anyway). */
export async function fetchSleep(supabase: SupabaseClient, userId: string): Promise<SleepLog[]> {
  return (unwrap(
    await supabase.from("sleep_logs").select("id, day, slept_at, woke_at, quality, duration_min").eq("user_id", userId).order("day", { ascending: false }).limit(30),
  ) ?? []) as SleepLog[];
}
/** Times are ISO strings. The server derives the day from the wake-up time in your timezone. */
export async function logSleep(supabase: SupabaseClient, sleptAtIso: string, wokeAtIso: string, quality: number | null): Promise<void> {
  unwrap(await supabase.rpc("log_sleep", { p_slept_at: sleptAtIso, p_woke_at: wokeAtIso, p_quality: quality }));
}
export async function deleteSleep(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("sleep_logs").delete().eq("id", id));
}

// ---------------------------------------------------------------- water

/** One day's entries (the database allows at most 100 per day). */
export async function fetchWaterDay(supabase: SupabaseClient, userId: string, day: string): Promise<WaterLog[]> {
  return (unwrap(await supabase.from("water_logs").select("id, day, ml, created_at").eq("user_id", userId).eq("day", day).order("created_at", { ascending: false }).limit(100)) ?? []) as WaterLog[];
}
export async function addWater(supabase: SupabaseClient, userId: string, day: string, ml: number): Promise<void> {
  unwrap(await supabase.from("water_logs").insert({ user_id: userId, day, ml }));
}
export async function deleteWater(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("water_logs").delete().eq("id", id));
}
export async function fetchWaterByDay(supabase: SupabaseClient, days = 7): Promise<{ day: string; ml: number }[]> {
  const rows = (unwrap(await supabase.rpc("water_by_day", { p_days: days })) ?? []) as { day: string; ml: number | string }[];
  return rows.map((r) => ({ day: r.day, ml: Number(r.ml) }));
}
export async function fetchWaterGoal(supabase: SupabaseClient, userId: string): Promise<number | null> {
  const row = unwrap(await supabase.from("profiles").select("daily_water_goal_ml").eq("id", userId).maybeSingle()) as { daily_water_goal_ml: number | null } | null;
  return row?.daily_water_goal_ml ?? null;
}
export async function setWaterGoal(supabase: SupabaseClient, userId: string, ml: number | null): Promise<void> {
  unwrap(await supabase.from("profiles").update({ daily_water_goal_ml: ml }).eq("id", userId));
}

// ---------------------------------------------------------------- routines

export interface RoutineWithSteps extends Routine {
  steps: RoutineStep[];
}

/** Active routines (max 10) with their steps (max 20 each) and which steps are checked on `day`. */
export async function fetchRoutines(supabase: SupabaseClient, userId: string, day: string) {
  const [routines, steps, checks] = await Promise.all([
    supabase.from("routines").select("id, name, period, archived_at").eq("user_id", userId).is("archived_at", null).order("created_at").limit(10),
    supabase.from("routine_steps").select("id, routine_id, title, position").eq("user_id", userId).order("position").order("created_at").limit(250),
    supabase.from("routine_checks").select("step_id").eq("user_id", userId).eq("day", day).limit(250),
  ]);
  const stepRows = (unwrap(steps) ?? []) as RoutineStep[];
  const list: RoutineWithSteps[] = ((unwrap(routines) ?? []) as Routine[]).map((r) => ({ ...r, steps: stepRows.filter((s) => s.routine_id === r.id) }));
  const checked = new Set(((unwrap(checks) ?? []) as { step_id: string }[]).map((c) => c.step_id));
  return { routines: list, checked };
}
export async function createRoutine(supabase: SupabaseClient, userId: string, name: string, period: Routine["period"]): Promise<void> {
  unwrap(await supabase.from("routines").insert({ user_id: userId, name: name.trim(), period }));
}
export async function deleteRoutine(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("routines").delete().eq("id", id));
}
export async function addRoutineStep(supabase: SupabaseClient, userId: string, routineId: string, title: string, position: number): Promise<void> {
  unwrap(await supabase.from("routine_steps").insert({ user_id: userId, routine_id: routineId, title: title.trim(), position }));
}
export async function deleteRoutineStep(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("routine_steps").delete().eq("id", id));
}
export async function setStepChecked(supabase: SupabaseClient, userId: string, stepId: string, day: string, checked: boolean): Promise<void> {
  if (checked) unwrap(await supabase.from("routine_checks").insert({ user_id: userId, step_id: stepId, day }));
  else unwrap(await supabase.from("routine_checks").delete().eq("step_id", stepId).eq("day", day));
}

// ---------------------------------------------------------------- mind (private)

export async function logMood(supabase: SupabaseClient, userId: string, m: { day: string; mood: number; energy?: number | null; note?: string | null }): Promise<void> {
  unwrap(await supabase.from("mood_logs").insert({ user_id: userId, day: m.day, mood: m.mood, energy: m.energy ?? null, note: m.note?.trim() || null }));
}
export async function fetchMoodRecent(supabase: SupabaseClient, userId: string): Promise<MoodLog[]> {
  return (unwrap(await supabase.from("mood_logs").select("id, day, mood, energy, note, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(30)) ?? []) as MoodLog[];
}
export async function deleteMood(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("mood_logs").delete().eq("id", id));
}
export async function fetchMoodByDay(supabase: SupabaseClient, days = 14): Promise<{ day: string; avg: number; n: number }[]> {
  const rows = (unwrap(await supabase.rpc("mood_by_day", { p_days: days })) ?? []) as { day: string; avg_mood: number | string; n: number | string }[];
  return rows.map((r) => ({ day: r.day, avg: Number(r.avg_mood), n: Number(r.n) }));
}

/** One page of entries, newest first, optionally filtered by a literal text search (wildcards are escaped). */
export async function fetchJournal(
  supabase: SupabaseClient,
  userId: string,
  opts: { limit?: number; search?: string } = {},
): Promise<{ rows: JournalEntry[]; total: number }> {
  let q = supabase
    .from("journal_entries")
    .select("id, day, title, body, created_at, updated_at", { count: "exact" })
    .eq("user_id", userId)
    .order("day", { ascending: false })
    .order("created_at", { ascending: false })
    .range(0, Math.min(Math.max(opts.limit ?? 10, 1), 100) - 1);
  const term = opts.search?.trim();
  if (term) q = q.ilike("body", `%${escapeLike(term)}%`);
  const { data, error, count } = await q;
  if (error) throw new Error(error.message);
  return { rows: (data ?? []) as JournalEntry[], total: count ?? 0 };
}
export async function createJournal(supabase: SupabaseClient, userId: string, e: { day: string; title?: string | null; body: string }): Promise<void> {
  unwrap(await supabase.from("journal_entries").insert({ user_id: userId, day: e.day, title: e.title?.trim() || null, body: e.body.trim() }));
}
export async function updateJournal(supabase: SupabaseClient, id: string, e: { title?: string | null; body: string }): Promise<void> {
  unwrap(await supabase.from("journal_entries").update({ title: e.title?.trim() || null, body: e.body.trim() }).eq("id", id));
}
export async function deleteJournal(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("journal_entries").delete().eq("id", id));
}

// ---------------------------------------------------------------- self-care

export async function fetchCareItems(supabase: SupabaseClient, userId: string): Promise<CareItem[]> {
  return (unwrap(await supabase.from("care_items").select("id, category, title, every_days, time_of_day, notes, archived_at").eq("user_id", userId).is("archived_at", null).order("created_at").limit(40)) ?? []) as CareItem[];
}
export async function fetchCareLastDone(supabase: SupabaseClient): Promise<Map<string, string>> {
  const rows = (unwrap(await supabase.rpc("care_last_done")) ?? []) as { item_id: string; last_day: string }[];
  return new Map(rows.map((r) => [r.item_id, r.last_day]));
}
export async function fetchCareDoneOn(supabase: SupabaseClient, userId: string, day: string): Promise<Set<string>> {
  const rows = (unwrap(await supabase.from("care_logs").select("item_id").eq("user_id", userId).eq("day", day).limit(60)) ?? []) as { item_id: string }[];
  return new Set(rows.map((r) => r.item_id));
}
export async function createCareItem(
  supabase: SupabaseClient,
  userId: string,
  c: { category: CareItem["category"]; title: string; every_days: number; time_of_day: CareItem["time_of_day"]; notes?: string | null },
): Promise<void> {
  unwrap(await supabase.from("care_items").insert({ user_id: userId, category: c.category, title: c.title.trim(), every_days: c.every_days, time_of_day: c.time_of_day, notes: c.notes?.trim() || null }));
}
export async function deleteCareItem(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("care_items").delete().eq("id", id));
}
export async function setCareDone(supabase: SupabaseClient, userId: string, itemId: string, day: string, done: boolean): Promise<void> {
  if (done) unwrap(await supabase.from("care_logs").insert({ user_id: userId, item_id: itemId, day }));
  else unwrap(await supabase.from("care_logs").delete().eq("item_id", itemId).eq("day", day));
}
