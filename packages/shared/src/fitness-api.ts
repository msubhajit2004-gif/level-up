import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllPages, unwrap } from "./api-utils";
import { addDays } from "./dates";
import type { BodyMeasurement, Workout, WorkoutKind, WeightLog } from "./types";

/** History shown in the apps. Stated in the UI so nothing is silently cut off. */
export const HISTORY_DAYS = 365;

const since = (today: string) => addDays(today, -(HISTORY_DAYS - 1));

export function fetchWeightLogs(supabase: SupabaseClient, userId: string, today: string): Promise<WeightLog[]> {
  return fetchAllPages<WeightLog>((from, to) =>
    supabase
      .from("weight_logs")
      .select("id, day, weight_kg, created_at")
      .eq("user_id", userId)
      .gte("day", since(today))
      .order("day", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/** One weight per day; logging the same day again replaces it. */
export async function logWeight(supabase: SupabaseClient, day: string, weightKg: number): Promise<void> {
  unwrap(await supabase.rpc("log_weight", { p_day: day, p_weight_kg: weightKg }));
}

export async function deleteWeightLog(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("weight_logs").delete().eq("id", id));
}

export function fetchMeasurements(supabase: SupabaseClient, userId: string, today: string): Promise<BodyMeasurement[]> {
  return fetchAllPages<BodyMeasurement>((from, to) =>
    supabase
      .from("body_measurements")
      .select("id, day, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, neck_cm")
      .eq("user_id", userId)
      .gte("day", since(today))
      .order("day", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export type MeasurementValues = Partial<Record<"waist" | "chest" | "hips" | "arm" | "thigh" | "neck", number | null>>;

/** Replaces the whole set of measurements for that day; at least one value is required. */
export async function logMeasurements(supabase: SupabaseClient, day: string, v: MeasurementValues): Promise<void> {
  unwrap(
    await supabase.rpc("log_measurements", {
      p_day: day,
      p_waist: v.waist ?? null,
      p_chest: v.chest ?? null,
      p_hips: v.hips ?? null,
      p_arm: v.arm ?? null,
      p_thigh: v.thigh ?? null,
      p_neck: v.neck ?? null,
    }),
  );
}

export async function deleteMeasurement(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("body_measurements").delete().eq("id", id));
}

export function fetchWorkouts(supabase: SupabaseClient, userId: string, today: string): Promise<Workout[]> {
  return fetchAllPages<Workout>((from, to) =>
    supabase
      .from("workouts")
      .select("id, day, kind, title, duration_min, notes, created_at")
      .eq("user_id", userId)
      .gte("day", since(today))
      .order("day", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export interface WorkoutResult {
  workout_id: string;
  xp_awarded: number;
  day: string;
}

/** The server picks "today" and decides XP (workouts of 10+ minutes logged for today, up to the daily cap). */
export async function logWorkout(
  supabase: SupabaseClient,
  w: { kind: WorkoutKind; title: string; duration_min: number; notes?: string | null; day?: string | null },
): Promise<WorkoutResult> {
  return unwrap(
    await supabase.rpc("log_workout", {
      p_kind: w.kind,
      p_title: w.title,
      p_duration_min: w.duration_min,
      p_notes: w.notes ?? null,
      p_day: w.day ?? null,
    }),
  ) as WorkoutResult;
}

export async function deleteWorkout(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("workouts").delete().eq("id", id));
}

export async function fetchRecentSteps(supabase: SupabaseClient, userId: string, today: string, days = 30) {
  const rows = unwrap(
    await supabase.from("daily_steps").select("day, steps, source").eq("user_id", userId).gte("day", addDays(today, -(days - 1))).order("day"),
  ) as { day: string; steps: number; source: "manual" | "health_connect" }[] | null;
  return rows ?? [];
}
