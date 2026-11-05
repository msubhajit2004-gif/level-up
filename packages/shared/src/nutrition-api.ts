import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import type { Food, MealLog, MealPhoto, MealType } from "./types";

const BUCKET = "private-photos";
const SIGNED_URL_SECONDS = 3600;

/** How many real food entries are imported. Zero means the one-time food import has not been done yet. */
export async function countFoods(supabase: SupabaseClient): Promise<number> {
  const { count, error } = await supabase.from("foods").select("fdc_id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function searchFoods(supabase: SupabaseClient, query: string, limit = 25): Promise<Food[]> {
  if (!query.trim()) return [];
  return (unwrap(await supabase.rpc("search_foods", { p_query: query, p_limit: limit })) ?? []) as Food[];
}

export async function fetchMeals(supabase: SupabaseClient, userId: string, day: string): Promise<MealLog[]> {
  const rows = unwrap(
    await supabase
      .from("meal_logs")
      .select("*, foods(description)")
      .eq("user_id", userId)
      .eq("day", day)
      .order("created_at")
      .limit(100),
  );
  return (rows ?? []) as unknown as MealLog[];
}

/** Only a food id and an amount are sent. The database fills in calories and macros from the food entry. */
export async function addMeal(
  supabase: SupabaseClient,
  userId: string,
  m: { day: string; mealType: MealType; foodId: number; grams: number },
): Promise<void> {
  unwrap(
    await supabase.from("meal_logs").insert({ user_id: userId, day: m.day, meal_type: m.mealType, food_id: m.foodId, grams: m.grams }),
  );
}

export async function updateMeal(supabase: SupabaseClient, id: string, patch: { grams?: number; meal_type?: MealType }): Promise<void> {
  unwrap(await supabase.from("meal_logs").update(patch).eq("id", id));
}

export async function deleteMeal(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("meal_logs").delete().eq("id", id));
}

export async function setCalorieGoal(supabase: SupabaseClient, userId: string, kcal: number | null): Promise<void> {
  unwrap(await supabase.from("profiles").update({ daily_calorie_goal: kcal }).eq("id", userId));
}

// ---------------------------------------------------------------- meal photos (stored privately, never analyzed)

export interface MealPhotoWithUrl extends MealPhoto {
  /** Short-lived signed URL, or null if it could not be created. */
  url: string | null;
}

export async function fetchMealPhotos(supabase: SupabaseClient, userId: string, day: string): Promise<MealPhotoWithUrl[]> {
  const rows = (unwrap(
    await supabase.from("meal_photos").select("*").eq("user_id", userId).eq("day", day).order("created_at").limit(20),
  ) ?? []) as MealPhoto[];
  if (rows.length === 0) return [];
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(
    rows.map((r) => r.storage_path),
    SIGNED_URL_SECONDS,
  );
  if (error) return rows.map((r) => ({ ...r, url: null }));
  const byPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.map((r) => ({ ...r, url: byPath.get(r.storage_path) ?? null }));
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" };

/** Uploads to `{userId}/meals/{file}` in the private bucket, then records it. Rolls the upload back if recording fails. */
export async function uploadMealPhoto(
  supabase: SupabaseClient,
  userId: string,
  p: { day: string; data: ArrayBuffer | Blob | Uint8Array; contentType: string; mealType?: MealType | null; caption?: string | null },
): Promise<void> {
  const ext = EXT[p.contentType.toLowerCase()];
  if (!ext) throw new Error("Use a JPEG, PNG, WebP or HEIC image");
  const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
  const path = `${userId}/meals/${name}`;

  const up = await supabase.storage.from(BUCKET).upload(path, p.data, { contentType: p.contentType, upsert: false });
  if (up.error) throw new Error(up.error.message);

  const ins = await supabase.from("meal_photos").insert({
    user_id: userId,
    day: p.day,
    meal_type: p.mealType ?? null,
    storage_path: path,
    caption: p.caption?.trim() || null,
  });
  if (ins.error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw new Error(ins.error.message);
  }
}

export async function deleteMealPhoto(supabase: SupabaseClient, photo: Pick<MealPhoto, "id" | "storage_path">): Promise<void> {
  unwrap(await supabase.from("meal_photos").delete().eq("id", photo.id));
  const rm = await supabase.storage.from(BUCKET).remove([photo.storage_path]);
  if (rm.error) throw new Error(`Photo entry removed, but the file could not be deleted: ${rm.error.message}`);
}
