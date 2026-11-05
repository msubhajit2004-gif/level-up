import { addDays, daysEndingAt } from "./dates";

/** How many days a sync covers (the server accepts at most 31, within the last 30 days). */
export const HEALTH_SYNC_DAYS = 30;
export const MAX_DAILY_STEPS = 200_000;

/** Offset of `timeZone` from UTC at a given instant, in ms (positive east of Greenwich). */
function tzOffsetMs(instantMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instantMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asIfUtc = Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second"));
  return asIfUtc - Math.floor(instantMs / 1000) * 1000;
}

/** The instant at which local date `day` begins in `timeZone` (DST-aware, so days may be 23 or 25 hours long). */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d);
  // Two passes: the first offset is taken near the wrong instant, the second corrects it across a DST change.
  let t = wall - tzOffsetMs(wall, timeZone);
  t = wall - tzOffsetMs(t, timeZone);
  return new Date(t);
}

/** Absolute [start, end) instants of a local day, so Health Connect is asked about exactly the user's own day. */
export function localDayBounds(day: string, timeZone: string): { start: Date; end: Date } {
  return { start: startOfLocalDay(day, timeZone), end: startOfLocalDay(addDays(day, 1), timeZone) };
}

/** The local dates a sync covers, oldest first, ending today. */
export function syncDays(today: string, count = HEALTH_SYNC_DAYS): string[] {
  return daysEndingAt(today, count);
}

export interface DaySteps {
  day: string;
  steps: number;
  /** True when Health Connect reported at least one data source for the day. */
  hasData: boolean;
}

/**
 * Turns per-day Health Connect results into the arrays the server expects. A day with no data source (or 0 steps)
 * is left out entirely: Health Connect reports 0 for "nothing recorded", and writing it would lock manual entry out.
 */
export function buildSyncBatch(results: DaySteps[]): { days: string[]; steps: number[] } {
  const byDay = new Map<string, number>();
  for (const r of results) {
    const steps = Math.round(r.steps);
    if (!r.hasData || !Number.isFinite(steps) || steps <= 0 || steps > MAX_DAILY_STEPS) continue;
    byDay.set(r.day, steps);
  }
  const days = [...byDay.keys()].sort();
  return { days, steps: days.map((d) => byDay.get(d)!) };
}
