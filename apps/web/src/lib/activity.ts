/**
 * Contribution-graph data. Everything here reads or derives from RECORDED rows only; nothing is estimated or filled in.
 *
 * A "contribution" is one tracked area with something logged on a day: a habit completed, a workout, a finished focus session,
 * a meal, water, sleep, or a mood check-in (up to 7 a day). This is the same definition the Progress page's activity streak and
 * shared `heatLevel` already use, so the graph, the streak and the heatmap colours always agree.
 */
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, deviceTimeZone, todayInTimeZone } from "@levelup/shared";
import { useSupabase } from "@/lib/hooks";

export interface ContribDay {
  day: string;
  habits: number;
  workouts: number;
  focus_minutes: number;
  meals_kcal: number;
  water_ml: number;
  sleep_min: number;
  mood: number | null;
}

export const emptyContribDay = (day: string): ContribDay => ({ day, habits: 0, workouts: 0, focus_minutes: 0, meals_kcal: 0, water_ml: 0, sleep_min: 0, mood: null });

/** How many of the 7 tracked areas have something logged. */
export function contribCount(d: ContribDay | undefined): number {
  if (!d) return 0;
  return [d.habits > 0, d.workouts > 0, d.focus_minutes > 0, d.meals_kcal > 0, d.water_ml > 0, d.sleep_min > 0, d.mood != null].filter(Boolean).length;
}

/** Five intensity levels (0 to 4). Same thresholds as the shared `heatLevel`: 0, 1, 2, 3 to 4, and 5+ areas. */
export function contribLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  return count <= 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count <= 4 ? 3 : 4;
}

// ---------------------------------------------------------------- the 52-week grid

export interface GridCell {
  day: string;
  /** False for padding cells outside the period (before it starts, or after today). */
  inRange: boolean;
}

export interface YearGrid {
  /** Columns are weeks (Monday to Sunday); each has 7 cells. */
  weeks: GridCell[][];
  /** First and last day that belong to the period (the last is today for the current year). */
  from: string;
  to: string;
  /** True for the current year: the 52 weeks ending this week, like GitHub's "last year" view. */
  rolling: boolean;
  months: { col: number; label: string }[];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 0 = Monday ... 6 = Sunday, computed in UTC so the device timezone can never shift a date. */
const dow = (iso: string) => (new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7;

/**
 * The current year is the 52 weeks ending this week (364 days + the partial week, 52 columns). A past year is its calendar year,
 * laid out in whole weeks (52 or 53 columns, as many as the year needs), with the days outside the year left blank.
 */
export function buildYearGrid(year: number, today: string): YearGrid {
  const currentYear = Number(today.slice(0, 4));
  const rolling = year >= currentYear;
  let start: string;
  let end: string;
  let from: string;
  let to: string;
  if (rolling) {
    end = addDays(today, 6 - dow(today));
    start = addDays(end, -(52 * 7 - 1));
    from = start;
    to = today;
  } else {
    from = `${year}-01-01`;
    to = `${year}-12-31`;
    start = addDays(from, -dow(from));
    end = addDays(to, 6 - dow(to));
  }
  const weeks: GridCell[][] = [];
  for (let monday = start; monday <= end; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => {
      const day = addDays(monday, i);
      return { day, inRange: day >= from && day <= to };
    }));
  }
  // Month labels sit above the first column of each month (judged by the column's Thursday), and never crowd each other.
  const months: { col: number; label: string }[] = [];
  let prev = -1;
  weeks.forEach((w, col) => {
    const m = Number(w[3].day.slice(5, 7)) - 1;
    if (m !== prev) {
      prev = m;
      if (w.some((c) => c.inRange)) months.push({ col, label: MONTHS[m] });
    }
  });
  const spaced = months.filter((m, i) => i === months.length - 1 || months[i + 1].col - m.col >= 3);
  return { weeks, from, to, rolling, months: spaced };
}

// ---------------------------------------------------------------- statistics

export interface ContribSummary {
  total: number;
  activeDays: number;
  longestStreak: number;
  /** Run of active days ending today (current year) or on the last day of a past year. A quiet today does not break it yet. */
  currentStreak: number;
}

export function summarize(grid: Pick<YearGrid, "from" | "to" | "rolling">, byDay: ReadonlyMap<string, ContribDay>, today: string): ContribSummary {
  const last = grid.rolling ? today : grid.to;
  let total = 0;
  let activeDays = 0;
  let longest = 0;
  let run = 0;
  for (let d = grid.from; d <= last; d = addDays(d, 1)) {
    const n = contribCount(byDay.get(d));
    total += n;
    if (n > 0) {
      activeDays++;
      run++;
      longest = Math.max(longest, run);
    } else run = 0;
  }
  let cursor = last;
  if (grid.rolling && contribCount(byDay.get(today)) === 0) cursor = addDays(today, -1); // today isn't over yet
  let current = 0;
  while (cursor >= grid.from && contribCount(byDay.get(cursor)) > 0) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { total, activeDays, longestStreak: longest, currentStreak: current };
}

// ---------------------------------------------------------------- reading recorded rows

type Row = Record<string, unknown>;
type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;

/** Supabase returns at most 1000 rows per request, so page through. Orders are total (day, id), so pages never overlap. */
async function allPages(page: (from: number, to: number) => Page): Promise<Row[]> {
  const out: Row[] = [];
  for (let i = 0; i < 60; i++) {
    const { data, error } = await page(i * 1000, i * 1000 + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
  throw new Error("Too much activity to load");
}

/** Every recorded activity from `from` to `to` (inclusive), grouped by day. Days with nothing recorded are simply absent. */
export async function fetchContributions(supabase: SupabaseClient, userId: string, from: string, to: string, timeZone: string): Promise<ContribDay[]> {
  const byDay = new Map<string, ContribDay>();
  const at = (day: string) => {
    let d = byDay.get(day);
    if (!d) byDay.set(day, (d = emptyContribDay(day)));
    return d;
  };
  const byDayTable = (table: string, cols: string) =>
    allPages((a, b) => supabase.from(table).select(cols).eq("user_id", userId).gte("day", from).lte("day", to).order("day").order("id").range(a, b));

  const [habits, workouts, meals, water, sleep, mood, focus] = await Promise.all([
    byDayTable("habit_completions", "day"),
    byDayTable("workouts", "day"),
    byDayTable("meal_logs", "day, kcal"),
    byDayTable("water_logs", "day, ml"),
    byDayTable("sleep_logs", "day, duration_min"),
    byDayTable("mood_logs", "day, mood"),
    // A focus session belongs to the day it finished, in the user's timezone; pad the bounds and filter after converting.
    allPages((a, b) =>
      supabase.from("focus_sessions").select("completed_at, credited_minutes").eq("user_id", userId).not("completed_at", "is", null)
        .gte("completed_at", `${addDays(from, -1)}T00:00:00Z`).lte("completed_at", `${addDays(to, 2)}T00:00:00Z`)
        .order("completed_at").order("id").range(a, b)),
  ]);

  for (const r of habits) at(String(r.day)).habits++;
  for (const r of workouts) at(String(r.day)).workouts++;
  for (const r of meals) at(String(r.day)).meals_kcal += Number(r.kcal ?? 0);
  for (const r of water) at(String(r.day)).water_ml += Number(r.ml ?? 0);
  for (const r of sleep) at(String(r.day)).sleep_min += Number(r.duration_min ?? 0);
  const moods = new Map<string, number[]>();
  for (const r of mood) moods.set(String(r.day), [...(moods.get(String(r.day)) ?? []), Number(r.mood)]);
  for (const [day, v] of moods) at(day).mood = v.reduce((s, x) => s + x, 0) / v.length;
  for (const r of focus) {
    const day = todayInTimeZone(timeZone, new Date(String(r.completed_at)));
    if (day >= from && day <= to) at(day).focus_minutes += Number(r.credited_minutes ?? 0);
  }
  return [...byDay.values()].map((d) => ({ ...d, meals_kcal: Math.round(d.meals_kcal * 10) / 10 })).sort((a, b) => a.day.localeCompare(b.day));
}

// ---------------------------------------------------------------- hooks

/** The year the account started, so the year picker never offers years with nothing in them. Falls back to the current year. */
export function useFirstYear(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({
    queryKey: ["firstYear", userId],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("created_at").eq("id", userId).maybeSingle();
      const y = Number(String((data as { created_at?: string } | null)?.created_at ?? "").slice(0, 4));
      return Number.isFinite(y) && y > 1999 ? y : Number(today?.slice(0, 4));
    },
    enabled: !!today,
  });
}

/** Recorded activity for one year of the graph, plus its statistics. */
export function useContributions(userId: string, today: string | undefined, year: number) {
  const supabase = useSupabase();
  const grid = today ? buildYearGrid(year, today) : null;
  const q = useQuery({
    queryKey: ["contributions", userId, year, today],
    queryFn: () => fetchContributions(supabase, userId, grid!.from, grid!.to, deviceTimeZone() || "UTC"),
    enabled: !!grid,
    staleTime: 60_000,
  });
  const byDay = new Map((q.data ?? []).map((d) => [d.day, d]));
  const summary = grid && today ? summarize(grid, byDay, today) : null;
  return { grid, byDay, summary, isLoading: q.isLoading, error: q.error as Error | null };
}
