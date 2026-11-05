import type { CareItem } from "./types";

// ---------------------------------------------------------------- sleep

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

export interface SleepStats {
  nights: number;
  avgMinutes: number;
  avgQuality: number | null;
  /** Spread of bedtimes in minutes (smaller = more regular). Null with fewer than 3 nights. */
  bedtimeSpreadMin: number | null;
}

/** Minutes after local noon, so bedtimes either side of midnight sit close together (23:30 -> 690, 00:30 -> 750). */
function bedtimeFromNoon(sleptAtIso: string, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).formatToParts(new Date(sleptAtIso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return (((h * 60 + m) - 12 * 60) + 1440) % 1440;
}

export function sleepStats(logs: { slept_at: string; duration_min: number; quality: number | null }[], timeZone?: string): SleepStats {
  if (logs.length === 0) return { nights: 0, avgMinutes: 0, avgQuality: null, bedtimeSpreadMin: null };
  const avg = logs.reduce((a, l) => a + l.duration_min, 0) / logs.length;
  const rated = logs.filter((l) => l.quality != null);
  const avgQ = rated.length ? rated.reduce((a, l) => a + (l.quality ?? 0), 0) / rated.length : null;
  let spread: number | null = null;
  if (logs.length >= 3) {
    const bt = logs.map((l) => bedtimeFromNoon(l.slept_at, timeZone));
    const mean = bt.reduce((a, b) => a + b, 0) / bt.length;
    spread = Math.round(Math.sqrt(bt.reduce((a, b) => a + (b - mean) ** 2, 0) / bt.length));
  }
  return { nights: logs.length, avgMinutes: Math.round(avg), avgQuality: avgQ == null ? null : Math.round(avgQ * 10) / 10, bedtimeSpreadMin: spread };
}

// ---------------------------------------------------------------- water

export const WATER_QUICK_ADD_ML = [150, 250, 330, 500] as const;

export function waterProgress(ml: number, goal: number | null): number {
  return !goal || goal <= 0 ? 0 : Math.min(1, ml / goal);
}

// ---------------------------------------------------------------- mind

export const MOOD_LABELS: Record<number, string> = { 1: "Very low", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };

/** Fixed writing prompts. These are static text, not generated. */
export const JOURNAL_PROMPTS = [
  "What is one thing that went well today?",
  "What is taking most of your attention right now?",
  "What would make tomorrow a good day?",
  "What are you grateful for this week?",
  "What did you learn recently that you want to remember?",
] as const;

/**
 * Escapes % and _ so they match literally in ILIKE. Note: PostgREST itself treats `*` in like/ilike patterns as a
 * wildcard, so a literal asterisk cannot be searched for through the API.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ---------------------------------------------------------------- self-care

export type CareState = "done_today" | "due" | "upcoming" | "never";

export interface CareStatus {
  state: CareState;
  /** Days since it was last done (null when never). */
  daysSince: number | null;
  /** Days until it is due again (0 or negative = due now). */
  dueInDays: number | null;
}

/** An item is due once `every_days` days have passed since it was last done. Never-done items are due now. */
export function careStatus(item: Pick<CareItem, "every_days">, lastDay: string | null, today: string): CareStatus {
  if (!lastDay) return { state: "never", daysSince: null, dueInDays: 0 };
  const since = Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(lastDay + "T00:00:00Z")) / 86_400_000);
  if (since === 0) return { state: "done_today", daysSince: 0, dueInDays: item.every_days };
  const dueIn = item.every_days - since;
  return { state: dueIn <= 0 ? "due" : "upcoming", daysSince: since, dueInDays: dueIn };
}

export const CARE_CATEGORIES = ["skincare", "haircare", "grooming"] as const;
export const CARE_LABELS: Record<(typeof CARE_CATEGORIES)[number], string> = { skincare: "Skincare", haircare: "Haircare", grooming: "Grooming" };

export const CARE_INTERVALS: { days: number; label: string }[] = [
  { days: 1, label: "Every day" },
  { days: 2, label: "Every 2 days" },
  { days: 3, label: "Every 3 days" },
  { days: 7, label: "Weekly" },
  { days: 14, label: "Every 2 weeks" },
  { days: 30, label: "Monthly" },
];
