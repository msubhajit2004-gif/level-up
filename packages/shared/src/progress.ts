import { addDays } from "./dates";

export interface DayActivity {
  day: string;
  habits_done: number;
  workouts: number;
  focus_minutes: number;
  meals_kcal: number;
  water_ml: number;
  sleep_min: number;
  mood_avg: number | null;
  steps: number | null;
  xp: number;
}

/** Which tracked areas have something logged on a day (steps and XP are excluded: one is imported, the other derived). */
export function activeAreas(d: DayActivity): number {
  return [d.habits_done > 0, d.workouts > 0, d.focus_minutes > 0, d.meals_kcal > 0, d.water_ml > 0, d.sleep_min > 0, d.mood_avg != null].filter(Boolean).length;
}

export const isActiveDay = (d: DayActivity): boolean => activeAreas(d) > 0;

/** Heatmap intensity 0 to 4 from how many areas were active that day. */
export function heatLevel(d: DayActivity): 0 | 1 | 2 | 3 | 4 {
  const n = activeAreas(d);
  return n === 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4;
}

/**
 * Consecutive active days ending today. If today has nothing logged yet the streak is still alive when yesterday was
 * active (the day is not over). Limited to the days supplied, so a streak longer than the window shows as the window.
 */
export function activityStreak(days: DayActivity[], today: string): number {
  const active = new Set(days.filter(isActiveDay).map((d) => d.day));
  let cursor = active.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (active.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export interface WeekTotals {
  xp: number;
  habits_done: number;
  workouts: number;
  focus_minutes: number;
  active_days: number;
}

function totals(days: DayActivity[]): WeekTotals {
  return days.reduce<WeekTotals>(
    (t, d) => ({
      xp: t.xp + d.xp,
      habits_done: t.habits_done + d.habits_done,
      workouts: t.workouts + d.workouts,
      focus_minutes: t.focus_minutes + d.focus_minutes,
      active_days: t.active_days + (isActiveDay(d) ? 1 : 0),
    }),
    { xp: 0, habits_done: 0, workouts: 0, focus_minutes: 0, active_days: 0 },
  );
}

/** The last 7 days against the 7 before them. Needs at least 14 days of data to be meaningful. */
export function weekOverWeek(days: DayActivity[]): { current: WeekTotals; previous: WeekTotals; hasPrevious: boolean } {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  const current = sorted.slice(-7);
  const previous = sorted.slice(-14, -7);
  return { current: totals(current), previous: totals(previous), hasPrevious: previous.length === 7 };
}

/** Percentage change, or null when there is no baseline to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Average of the days that have a value (e.g. sleep minutes across nights actually logged). */
export function averageOf(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x != null && x > 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Splits days into week columns (Monday to Sunday) for a heatmap, padding the first week. */
export function heatmapWeeks(days: DayActivity[]): (DayActivity | null)[][] {
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
  if (sorted.length === 0) return [];
  const dow = (iso: string) => (new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7; // Monday = 0
  const weeks: (DayActivity | null)[][] = [];
  let col: (DayActivity | null)[] = Array.from({ length: dow(sorted[0].day) }, () => null);
  for (const d of sorted) {
    col.push(d);
    if (col.length === 7) {
      weeks.push(col);
      col = [];
    }
  }
  if (col.length) weeks.push([...col, ...Array.from({ length: 7 - col.length }, () => null)]);
  return weeks;
}
