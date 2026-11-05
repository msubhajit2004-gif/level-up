import { addDays } from "./dates";
import type { DsaSummaryRow, PlacementCategory, StudyTask } from "./types";

// ---------------------------------------------------------------- Pomodoro (the server owns the clock)

export const FOCUS_COMPLETE_RATIO = 0.95; // mirrors complete_focus_session
export const FOCUS_MIN_XP_MINUTES = 15;
export const FOCUS_PRESETS = [25, 45, 50, 90] as const;

/** Seconds left, computed from the server's `started_at`, so it survives reloads and backgrounding. */
export function focusRemainingSeconds(startedAt: string | Date, plannedMinutes: number, now: Date = new Date()): number {
  const end = new Date(startedAt).getTime() + plannedMinutes * 60_000;
  return Math.max(0, Math.ceil((end - now.getTime()) / 1000));
}

/** True once the server will accept completion (95% of the planned time has elapsed). */
export function focusCanComplete(startedAt: string | Date, plannedMinutes: number, now: Date = new Date()): boolean {
  return now.getTime() - new Date(startedAt).getTime() >= plannedMinutes * 60_000 * FOCUS_COMPLETE_RATIO;
}

export function focusProgress(startedAt: string | Date, plannedMinutes: number, now: Date = new Date()): number {
  const total = plannedMinutes * 60;
  return total <= 0 ? 0 : Math.min(1, 1 - focusRemainingSeconds(startedAt, plannedMinutes, now) / total);
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Classic Pomodoro rhythm, kept on the device (breaks are not recorded): 5 min break, every 4th is 15 min. */
export function nextBreakMinutes(completedFocusBlocks: number): number {
  return completedFocusBlocks > 0 && completedFocusBlocks % 4 === 0 ? 15 : 5;
}

// ---------------------------------------------------------------- planner

export interface TaskBuckets {
  overdue: StudyTask[];
  today: StudyTask[];
  upcoming: StudyTask[];
  someday: StudyTask[];
  done: StudyTask[];
}

export function bucketTasks(tasks: StudyTask[], today: string): TaskBuckets {
  const b: TaskBuckets = { overdue: [], today: [], upcoming: [], someday: [], done: [] };
  for (const t of tasks) {
    if (t.done_at) b.done.push(t);
    else if (!t.due_date) b.someday.push(t);
    else if (t.due_date < today) b.overdue.push(t);
    else if (t.due_date === today) b.today.push(t);
    else b.upcoming.push(t);
  }
  const byDue = (a: StudyTask, c: StudyTask) => (a.due_date ?? "").localeCompare(c.due_date ?? "");
  b.overdue.sort(byDue);
  b.upcoming.sort(byDue);
  return b;
}

// ---------------------------------------------------------------- DSA

export interface DsaTotals {
  solved: number;
  attempted: number;
  review: number;
  byDifficulty: Record<"easy" | "medium" | "hard", number>;
  /** Topics sorted by solved count, fewest first: a hint for what to practise next. */
  topicsByCoverage: { topic: string; solved: number }[];
}

const TOPICS = ["arrays", "strings", "linked_list", "stack_queue", "trees", "graphs", "dp", "greedy", "backtracking", "binary_search", "heap", "math", "bit"];

export function summarizeDsa(rows: DsaSummaryRow[]): DsaTotals {
  const t: DsaTotals = { solved: 0, attempted: 0, review: 0, byDifficulty: { easy: 0, medium: 0, hard: 0 }, topicsByCoverage: [] };
  const solvedByTopic = new Map<string, number>(TOPICS.map((k) => [k, 0]));
  for (const r of rows) {
    const n = Number(r.n);
    if (r.status === "solved") {
      t.solved += n;
      t.byDifficulty[r.difficulty] += n;
      solvedByTopic.set(r.topic, (solvedByTopic.get(r.topic) ?? 0) + n);
    } else if (r.status === "attempted") t.attempted += n;
    else t.review += n;
  }
  t.topicsByCoverage = [...solvedByTopic.entries()].filter(([k]) => TOPICS.includes(k)).map(([topic, solved]) => ({ topic, solved })).sort((a, b) => a.solved - b.solved || a.topic.localeCompare(b.topic));
  return t;
}

// ---------------------------------------------------------------- placement

export const PLACEMENT_CATEGORIES: readonly PlacementCategory[] = ["aptitude", "technical", "dsa", "hr", "resume", "projects", "mock", "company", "other"];

/** A starting checklist the user can choose to add (never added automatically). */
export const PLACEMENT_SUGGESTIONS: readonly { category: PlacementCategory; title: string }[] = [
  { category: "resume", title: "Write a one-page resume" },
  { category: "resume", title: "Get the resume reviewed by a senior or mentor" },
  { category: "projects", title: "Prepare a 2-minute explanation of each project" },
  { category: "dsa", title: "Solve 100 problems across the core topics" },
  { category: "technical", title: "Revise operating systems basics" },
  { category: "technical", title: "Revise DBMS and SQL queries" },
  { category: "technical", title: "Revise computer networks basics" },
  { category: "technical", title: "Revise OOP concepts" },
  { category: "aptitude", title: "Practise quantitative aptitude" },
  { category: "aptitude", title: "Practise logical reasoning and verbal ability" },
  { category: "hr", title: "Prepare answers for common HR questions" },
  { category: "mock", title: "Do a mock technical interview" },
];

export function missingSuggestions(existing: { category: string; title: string }[]) {
  const have = new Set(existing.map((e) => `${e.category}|${e.title}`));
  return PLACEMENT_SUGGESTIONS.filter((s) => !have.has(`${s.category}|${s.title}`));
}

export const APPLICATION_STATUSES = ["wishlist", "applied", "oa", "interview", "offer", "rejected", "withdrawn"] as const;

export const APPLICATION_LABELS: Record<(typeof APPLICATION_STATUSES)[number], string> = {
  wishlist: "Wishlist",
  applied: "Applied",
  oa: "Online assessment",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** Days until an upcoming date (negative when past); null when there is none. */
export function daysUntil(date: string | null, today: string): number | null {
  if (!date) return null;
  const a = Date.parse(today + "T00:00:00Z");
  const b = Date.parse(date + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

export const addDaysISO = addDays;
