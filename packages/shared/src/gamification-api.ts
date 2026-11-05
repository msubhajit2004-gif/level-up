import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages, unwrap } from "./api-utils";
import type { DayActivity } from "./progress";

export interface AchievementStatus {
  key: string;
  title: string;
  description: string;
  threshold: number;
  value: number;
  unlocked_at: string | null;
}

export interface ChallengeStatus {
  key: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  xp: number;
  week_start: string;
  week_end: string;
  claimed: boolean;
}

export async function fetchAchievements(supabase: SupabaseClient): Promise<AchievementStatus[]> {
  const rows = (unwrap(await supabase.rpc("get_achievements")) ?? []) as (Omit<AchievementStatus, "value"> & { value: number | string })[];
  return rows.map((r) => ({ ...r, value: Number(r.value) }));
}

/** Unlocks everything now earned and returns the keys that are newly unlocked (empty when nothing new). */
export async function refreshAchievements(supabase: SupabaseClient): Promise<string[]> {
  return (unwrap(await supabase.rpc("refresh_achievements")) ?? []) as string[];
}

/** Unlocks what is newly earned and returns the TITLES of the new badges (empty when nothing new). */
export async function unlockAndDescribeAchievements(supabase: SupabaseClient): Promise<string[]> {
  const keys = await refreshAchievements(supabase);
  if (keys.length === 0) return [];
  const all = await fetchAchievements(supabase);
  return keys.map((k) => all.find((a) => a.key === k)?.title ?? k);
}

export async function fetchChallenges(supabase: SupabaseClient): Promise<ChallengeStatus[]> {
  return (unwrap(await supabase.rpc("get_challenges")) ?? []) as ChallengeStatus[];
}

export async function claimChallenge(supabase: SupabaseClient, key: string): Promise<{ already_claimed: boolean; xp_awarded: number }> {
  return unwrap(await supabase.rpc("claim_challenge", { p_key: key })) as { already_claimed: boolean; xp_awarded: number };
}

export async function fetchDailyActivity(supabase: SupabaseClient, days = 30): Promise<DayActivity[]> {
  const rows = (unwrap(await supabase.rpc("get_daily_activity", { p_days: days })) ?? []) as Record<string, unknown>[];
  const num = (v: unknown) => Number(v ?? 0);
  const orNull = (v: unknown) => (v == null ? null : Number(v));
  return rows.map((r) => ({
    day: String(r.day),
    habits_done: num(r.habits_done),
    workouts: num(r.workouts),
    focus_minutes: num(r.focus_minutes),
    meals_kcal: num(r.meals_kcal),
    water_ml: num(r.water_ml),
    sleep_min: num(r.sleep_min),
    mood_avg: orNull(r.mood_avg),
    steps: orNull(r.steps),
    xp: num(r.xp),
  }));
}

// ---------------------------------------------------------------- settings, export, deletion

export async function updateDisplayName(supabase: SupabaseClient, userId: string, name: string): Promise<void> {
  unwrap(await supabase.from("profiles").update({ display_name: name.trim() }).eq("id", userId));
}

/** Every table that holds the user's own data, with the column that identifies the owner and a stable paging order. */
export const EXPORT_TABLES: readonly { table: string; owner: "id" | "user_id"; order: string }[] = [
  { table: "profiles", owner: "id", order: "id" },
  { table: "goals", owner: "user_id", order: "id" },
  { table: "habits", owner: "user_id", order: "id" },
  { table: "habit_completions", owner: "user_id", order: "id" },
  { table: "xp_events", owner: "user_id", order: "id" },
  { table: "daily_steps", owner: "user_id", order: "day" },
  { table: "meal_logs", owner: "user_id", order: "id" },
  { table: "meal_photos", owner: "user_id", order: "id" },
  { table: "weight_logs", owner: "user_id", order: "id" },
  { table: "body_measurements", owner: "user_id", order: "id" },
  { table: "workouts", owner: "user_id", order: "id" },
  { table: "body_photos", owner: "user_id", order: "id" },
  { table: "body_goals", owner: "user_id", order: "id" },
  { table: "body_milestones", owner: "user_id", order: "id" },
  { table: "subjects", owner: "user_id", order: "id" },
  { table: "study_tasks", owner: "user_id", order: "id" },
  { table: "focus_sessions", owner: "user_id", order: "id" },
  { table: "dsa_problems", owner: "user_id", order: "id" },
  { table: "placement_tasks", owner: "user_id", order: "id" },
  { table: "job_applications", owner: "user_id", order: "id" },
  { table: "sleep_logs", owner: "user_id", order: "id" },
  { table: "water_logs", owner: "user_id", order: "id" },
  { table: "routines", owner: "user_id", order: "id" },
  { table: "routine_steps", owner: "user_id", order: "id" },
  { table: "routine_checks", owner: "user_id", order: "id" },
  { table: "mood_logs", owner: "user_id", order: "id" },
  { table: "journal_entries", owner: "user_id", order: "id" },
  { table: "care_items", owner: "user_id", order: "id" },
  { table: "care_logs", owner: "user_id", order: "id" },
  { table: "challenge_claims", owner: "user_id", order: "id" },
  { table: "user_achievements", owner: "user_id", order: "key" },
];

export interface DataExport {
  exported_at: string;
  note: string;
  tables: Record<string, unknown[]>;
}

/**
 * Collects all of the user's own rows, paging every table so nothing is cut off at the API's 1000-row limit.
 * Photo FILES are not included (only their records); download those from the app.
 */
export async function exportMyData(supabase: SupabaseClient, userId: string): Promise<DataExport> {
  const tables: Record<string, unknown[]> = {};
  for (const t of EXPORT_TABLES) {
    tables[t.table] = await fetchAllPages<Record<string, unknown>>((from, to) =>
      supabase.from(t.table).select("*").eq(t.owner, userId).order(t.order).range(from, to),
    );
  }
  return {
    exported_at: new Date().toISOString(),
    note: "Your LEVEL UP data. Photo files are not included, only their records.",
    tables,
  };
}

const PHOTO_BUCKET = "private-photos";
const LIST_PAGE = 100;
const MAX_DEPTH = 8;
const MAX_FILES = 100_000;

/**
 * Every file the user owns under `{userId}/`, found by walking the whole prefix. The storage policy lets a user write
 * anywhere in their own folder, so cleaning only `meals/` and `body/` would leave other files behind. Folders come back from
 * `list` with a null id; files have one.
 */
export async function listAllPhotoFiles(supabase: SupabaseClient, userId: string): Promise<string[]> {
  const files: string[] = [];
  const stack: { dir: string; depth: number }[] = [{ dir: userId, depth: 0 }];
  while (stack.length > 0) {
    const { dir, depth } = stack.pop()!;
    for (let offset = 0; ; offset += LIST_PAGE) {
      const { data, error } = await supabase.storage.from(PHOTO_BUCKET).list(dir, { limit: LIST_PAGE, offset });
      if (error) throw new Error(error.message);
      const entries = data ?? [];
      for (const e of entries) {
        const path = `${dir}/${e.name}`;
        if (e.id) files.push(path);
        else if (depth < MAX_DEPTH) stack.push({ dir: path, depth: depth + 1 });
      }
      if (files.length > MAX_FILES) throw new Error("Too many files to delete in one go");
      if (entries.length < LIST_PAGE) break;
    }
  }
  return files;
}

/** Removes every stored photo file the user owns. SQL deletion cannot remove files, so the app does it first. */
export async function deleteAllPhotoFiles(supabase: SupabaseClient, userId: string): Promise<number> {
  // Collect first, then delete, so paging is never disturbed by removals.
  const files = await listAllPhotoFiles(supabase, userId);
  for (let i = 0; i < files.length; i += LIST_PAGE) {
    const rm = await supabase.storage.from(PHOTO_BUCKET).remove(files.slice(i, i + LIST_PAGE));
    if (rm.error) throw new Error(rm.error.message);
  }
  return files.length;
}

/**
 * Permanently deletes the signed-in account. Photo files are removed first (the database cannot do that), then the
 * server function deletes the account and, by cascade, every row. If the second step fails after files were already
 * removed, the message says so plainly instead of showing only a raw error.
 */
export async function deleteMyAccount(supabase: SupabaseClient, userId: string): Promise<void> {
  const removed = await deleteAllPhotoFiles(supabase, userId);
  const { error } = await supabase.rpc("delete_my_account", { p_confirm: "DELETE MY ACCOUNT" });
  if (error) {
    throw new Error(
      removed > 0
        ? `Your ${removed} stored photo${removed === 1 ? " was" : "s were"} removed, but the account itself could not be deleted (${error.message}). Try again, or contact support.`
        : error.message,
    );
  }
}

export const DELETE_CONFIRMATION = "DELETE MY ACCOUNT";
