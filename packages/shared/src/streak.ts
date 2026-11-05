import { addDays } from "./dates";

/**
 * Current streak = number of consecutive days with a completion, ending today. If today is not done
 * yet the streak is still alive when yesterday was done (the day is not over), so it ends yesterday.
 */
export function computeStreak(completedDays: Iterable<string>, today: string): number {
  const days = new Set(completedDays);
  let cursor = days.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}
