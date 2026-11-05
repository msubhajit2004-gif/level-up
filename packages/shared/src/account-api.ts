import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import { deviceTimeZone, todayInTimeZone } from "./timezone";
import type { XpRule } from "./types";

export async function fetchXpRules(supabase: SupabaseClient): Promise<XpRule[]> {
  return (unwrap(await supabase.from("xp_rules").select("*").order("source")) ?? []) as XpRule[];
}

/** Stores the user's IANA timezone so the server computes "today" and daily XP caps in local time. */
export async function setTimezone(supabase: SupabaseClient, timeZone: string): Promise<void> {
  unwrap(await supabase.rpc("set_timezone", { p_tz: timeZone }));
}

/**
 * Aligns the stored timezone with the device's. Returns true when it changed (callers should then
 * refetch, since "today" moved). Unknown/unsupported device zones are ignored rather than thrown.
 */
export async function syncTimezone(supabase: SupabaseClient, userId: string): Promise<boolean> {
  const device = deviceTimeZone();
  if (!device) return false;
  const row = unwrap(await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle()) as
    | { timezone: string }
    | null;
  if (!row || row.timezone === device) return false;
  try {
    await setTimezone(supabase, device);
    return true;
  } catch {
    return false;
  }
}

/** The user's local date in their stored timezone, i.e. the same "today" the server uses. */
export async function fetchToday(supabase: SupabaseClient, userId: string): Promise<string> {
  const row = unwrap(await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle()) as { timezone: string } | null;
  return todayInTimeZone(row?.timezone ?? "UTC");
}

/** The user's stored IANA timezone (what the server uses for "today"), defaulting to UTC. */
export async function fetchTimezone(supabase: SupabaseClient, userId: string): Promise<string> {
  const row = unwrap(await supabase.from("profiles").select("timezone").eq("id", userId).maybeSingle()) as { timezone: string } | null;
  return row?.timezone ?? "UTC";
}
