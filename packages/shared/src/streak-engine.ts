/**
 * Streak and goal penalty evaluation engine (TypeScript implementation matching services/streak-engine).
 * Pure functions: no I/O, no storage, deterministic rules.
 */

export const WINDOW_DAYS = 14;
export const HABIT_MIN_STREAK = 3;
export const HABIT_BASE = 2;
export const HABIT_STREAK_CAP = 5;
export const GOAL_PENALTY = 10;
export const RECOVERY_PER_ACTIVE_DAY = 1;
export const AT_RISK_AT = 28;
export const LEVEL_DOWN_AT = 40;

export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;
export const MAX_TEXT_BYTES = 200;
export const MAX_HABITS = 200;
export const MAX_GOALS = 500;
export const MAX_COMPLETIONS = 20_000;

export interface HabitItem {
  id: string;
  title: string;
}

export interface CompletionItem {
  habit_id: string;
  day: string;
}

export interface GoalItem {
  id: string;
  title: string;
  target_date?: string | null;
  completed_at?: string | null;
}

export interface StreakEngineInput {
  today: string;
  habits: HabitItem[];
  completions: CompletionItem[];
  goals: GoalItem[];
}

export interface PenaltyEvent {
  kind: "habit" | "goal";
  ref_id: string;
  title: string;
  day: string;
  points: number;
  detail: string;
}

export interface PenaltyState {
  penalty_points: number;
  gross_penalties: number;
  recovery: number;
  level_down: boolean;
  at_risk: boolean;
  at_risk_at: number;
  level_down_at: number;
  window_days: number;
  skipped_records?: number;
  events: PenaltyEvent[];
}

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  switch (m) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return isLeap(y) ? 29 : 28;
  }
}

export function daysFromCivil(y: number, m: number, d: number): number {
  const yAdj = m <= 2 ? y - 1 : y;
  const era = Math.floor(yAdj >= 0 ? yAdj / 400 : (yAdj - 399) / 400);
  const yoe = yAdj - era * 400;
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function formatDay(z: number): string {
  const zAdj = z + 719468;
  const era = Math.floor(zAdj >= 0 ? zAdj / 146097 : (zAdj - 146096) / 146097);
  const doe = zAdj - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  let y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  if (m <= 2) y += 1;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseDay(s: string): number {
  if (typeof s !== "string" || s.length < 10) {
    throw new Error("bad date: expected YYYY-MM-DD");
  }
  const prefix = s.slice(0, 10);
  if (prefix[4] !== "-" || prefix[7] !== "-") {
    throw new Error("bad date: expected YYYY-MM-DD");
  }
  const yStr = prefix.slice(0, 4);
  const mStr = prefix.slice(5, 7);
  const dStr = prefix.slice(8, 10);

  if (!/^\d{4}$/.test(yStr) || !/^\d{2}$/.test(mStr) || !/^\d{2}$/.test(dStr)) {
    throw new Error("bad date: expected YYYY-MM-DD");
  }

  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  if (y < MIN_YEAR || y > MAX_YEAR || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) {
    throw new Error("bad date: expected YYYY-MM-DD");
  }

  return daysFromCivil(y, m, d);
}

function checkText(what: string, v: string) {
  if (!v || v.length > MAX_TEXT_BYTES) {
    throw new Error(`${what} must be 1 to ${MAX_TEXT_BYTES} bytes`);
  }
}

export function evaluateStreakPenalties(input: StreakEngineInput): PenaltyState {
  if (
    input.habits.length > MAX_HABITS ||
    input.goals.length > MAX_GOALS ||
    input.completions.length > MAX_COMPLETIONS
  ) {
    throw new Error("too much data in one request");
  }

  for (const h of input.habits) {
    checkText("habit id", h.id);
    checkText("habit title", h.title);
  }
  for (const g of input.goals) {
    checkText("goal id", g.id);
    checkText("goal title", g.title);
  }
  for (const c of input.completions) {
    checkText("completion habit_id", c.habit_id);
  }

  const today = parseDay(input.today);
  const first = today - WINDOW_DAYS;
  const last = today - 1; // today is not finished yet

  const seenHabits = new Set<string>();
  const habits: HabitItem[] = [];
  for (const h of input.habits) {
    if (!seenHabits.has(h.id)) {
      seenHabits.add(h.id);
      habits.push(h);
    }
  }

  const seenGoals = new Set<string>();
  const goals: GoalItem[] = [];
  for (const g of input.goals) {
    if (!seenGoals.has(g.id)) {
      seenGoals.add(g.id);
      goals.push(g);
    }
  }

  const done = new Map<string, Set<number>>();
  const anyDone = new Set<number>();
  let skipped = 0;

  for (const c of input.completions) {
    let d: number;
    try {
      d = parseDay(c.day);
    } catch {
      skipped += 1;
      continue;
    }

    let set = done.get(c.habit_id);
    if (!set) {
      set = new Set<number>();
      done.set(c.habit_id, set);
    }
    set.add(d);

    if (d >= first && d <= last && seenHabits.has(c.habit_id)) {
      anyDone.add(d);
    }
  }

  const events: PenaltyEvent[] = [];

  for (const h of habits) {
    const days = done.get(h.id);
    if (!days) continue;

    for (let d = first; d <= last; d++) {
      if (days.has(d) || !days.has(d - 1)) {
        continue;
      }

      let len = 0;
      while (len < 400 && days.has(d - 1 - len)) {
        len += 1;
      }
      if (len < HABIT_MIN_STREAK) {
        continue;
      }

      events.push({
        kind: "habit",
        ref_id: h.id,
        title: h.title,
        day: formatDay(d),
        points: HABIT_BASE + Math.min(len, HABIT_STREAK_CAP),
        detail: `${len}-day streak broken`,
      });
    }
  }

  for (const g of goals) {
    if (g.completed_at) {
      continue;
    }
    if (!g.target_date) {
      continue;
    }

    let td: number;
    try {
      td = parseDay(g.target_date);
    } catch {
      skipped += 1;
      continue;
    }

    if (td >= first && td <= last) {
      events.push({
        kind: "goal",
        ref_id: g.id,
        title: g.title,
        day: formatDay(td),
        points: GOAL_PENALTY,
        detail: "Goal missed its target date",
      });
    }
  }

  // Sort by: day DESC, points DESC, ref_id ASC
  events.sort((a, b) => {
    if (a.day !== b.day) return b.day.localeCompare(a.day);
    if (a.points !== b.points) return b.points - a.points;
    return a.ref_id.localeCompare(b.ref_id);
  });

  const gross = events.reduce((sum, e) => sum + e.points, 0);
  const recovery = anyDone.size * RECOVERY_PER_ACTIVE_DAY;
  const points = Math.max(0, gross - recovery);
  const levelDown = points >= LEVEL_DOWN_AT;

  return {
    penalty_points: points,
    gross_penalties: gross,
    recovery,
    level_down: levelDown,
    at_risk: !levelDown && points >= AT_RISK_AT,
    at_risk_at: AT_RISK_AT,
    level_down_at: LEVEL_DOWN_AT,
    window_days: WINDOW_DAYS,
    skipped_records: skipped,
    events,
  };
}
