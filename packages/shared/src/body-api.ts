import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import { addDays } from "./dates";
import type {
  ActivityLevel,
  BodyGoal,
  BodyMilestone,
  BodyPhoto,
  BodyPose,
  BodyRules,
  Sex,
  WeighInStatus,
} from "./types";
import type { WeighInPoint } from "./body";

const BUCKET = "private-photos";
const SIGNED_URL_SECONDS = 3600;

export async function fetchBodyRules(supabase: SupabaseClient): Promise<BodyRules> {
  return unwrap(await supabase.from("body_rules").select("*").single()) as BodyRules;
}

export interface BodyGoalWithLevel extends BodyGoal {
  unlocked: number;
}

/** Number of milestones unlocked for a goal (BODY LEVEL = 1 + this). */
export async function countMilestones(supabase: SupabaseClient, goalId: string): Promise<number> {
  const { count, error } = await supabase.from("body_milestones").select("id", { count: "exact", head: true }).eq("goal_id", goalId);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function fetchActiveBodyGoal(supabase: SupabaseClient, userId: string): Promise<BodyGoalWithLevel | null> {
  const goal = unwrap(
    await supabase.from("body_goals").select("*").eq("user_id", userId).is("archived_at", null).maybeSingle(),
  ) as BodyGoal | null;
  if (!goal) return null;
  return { ...goal, unlocked: await countMilestones(supabase, goal.id) };
}

export async function fetchBodyGoalHistory(supabase: SupabaseClient, userId: string): Promise<BodyGoal[]> {
  return (unwrap(
    await supabase.from("body_goals").select("*").eq("user_id", userId).not("archived_at", "is", null).order("archived_at", { ascending: false }).limit(20),
  ) ?? []) as BodyGoal[];
}

export async function fetchMilestones(supabase: SupabaseClient, goalId: string): Promise<BodyMilestone[]> {
  return (unwrap(await supabase.from("body_milestones").select("k, weight_kg, unlocked_at").eq("goal_id", goalId).order("k").limit(250)) ?? []) as BodyMilestone[];
}

/** The server takes the START weight from your latest weigh-in; only the target and step are sent. */
export async function setBodyGoal(supabase: SupabaseClient, targetKg: number, stepKg: number | null): Promise<void> {
  unwrap(await supabase.rpc("set_body_goal", { p_target_kg: targetKg, p_step_kg: stepKg }));
}

export async function archiveBodyGoal(supabase: SupabaseClient): Promise<void> {
  unwrap(await supabase.rpc("archive_body_goal"));
}

/** Per-weigh-in verification state for the active goal, straight from the database's single definition. */
export async function fetchWeighInStatus(supabase: SupabaseClient): Promise<WeighInStatus[]> {
  return (unwrap(await supabase.rpc("get_weighin_status")) ?? []) as WeighInStatus[];
}

export interface BodyProfileInput {
  height_cm: number | null;
  sex: Sex | null;
  birth_year: number | null;
  activity_level: ActivityLevel | null;
}

export async function saveBodyProfile(supabase: SupabaseClient, userId: string, v: BodyProfileInput): Promise<void> {
  unwrap(await supabase.from("profiles").update(v).eq("id", userId));
}

export async function fetchTrendPoints(supabase: SupabaseClient, userId: string, today: string, days = 28): Promise<WeighInPoint[]> {
  const rows = (unwrap(
    await supabase.from("weight_logs").select("day, weight_kg").eq("user_id", userId).gte("day", addDays(today, -(days - 1))).order("day").limit(100),
  ) ?? []) as { day: string; weight_kg: number }[];
  return rows.map((r) => ({ day: r.day, kg: Number(r.weight_kg) }));
}

// ---------------------------------------------------------------- body photos (private gallery, paged)

export interface BodyPhotoWithUrl extends BodyPhoto {
  url: string | null;
}

export async function fetchBodyPhotos(
  supabase: SupabaseClient,
  userId: string,
  opts: { limit?: number; pose?: BodyPose | null } = {},
): Promise<{ photos: BodyPhotoWithUrl[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 24, 1), 100);
  let q = supabase
    .from("body_photos")
    .select("id, day, pose, storage_path, note, created_at", { count: "exact" })
    .eq("user_id", userId)
    .order("day", { ascending: false })
    .order("created_at", { ascending: false })
    .range(0, limit - 1);
  if (opts.pose) q = q.eq("pose", opts.pose);
  const { data, error, count } = await q;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as BodyPhoto[];
  if (rows.length === 0) return { photos: [], total: count ?? 0 };

  // Signed URLs are requested only for the page being shown.
  const signed = await supabase.storage.from(BUCKET).createSignedUrls(rows.map((r) => r.storage_path), SIGNED_URL_SECONDS);
  const byPath = new Map((signed.data ?? []).map((d) => [d.path, d.signedUrl]));
  return { photos: rows.map((r) => ({ ...r, url: byPath.get(r.storage_path) ?? null })), total: count ?? rows.length };
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };

/** Uploads to `{userId}/body/{file}` in the private bucket, then records it. Rolls the upload back if recording fails. */
export async function uploadBodyPhoto(
  supabase: SupabaseClient,
  userId: string,
  p: { day: string; pose: BodyPose; data: ArrayBuffer | Blob | Uint8Array; contentType: string; note?: string | null },
): Promise<void> {
  const ext = EXT[p.contentType.toLowerCase()];
  if (!ext) throw new Error("Use a JPEG, PNG, WebP or HEIC image");
  const path = `${userId}/body/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

  const up = await supabase.storage.from(BUCKET).upload(path, p.data, { contentType: p.contentType, upsert: false });
  if (up.error) throw new Error(up.error.message);

  const ins = await supabase.from("body_photos").insert({ user_id: userId, day: p.day, pose: p.pose, storage_path: path, note: p.note?.trim() || null });
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(ins.error.message);
  }
}

export async function deleteBodyPhoto(supabase: SupabaseClient, photo: Pick<BodyPhoto, "id" | "storage_path">): Promise<void> {
  unwrap(await supabase.from("body_photos").delete().eq("id", photo.id));
  const rm = await supabase.storage.from(BUCKET).remove([photo.storage_path]);
  if (rm.error) throw new Error(`Photo entry removed, but the file could not be deleted: ${rm.error.message}`);
}
