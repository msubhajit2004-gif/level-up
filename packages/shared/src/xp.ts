export interface XpResult {
  already_completed: boolean;
  xp_awarded: number;
}

export interface XpMessage {
  kind: "success" | "info";
  message: string;
}

/** Turns an RPC result into the toast text shown on both platforms. */
export function describeXpResult(r: XpResult, what: "habit" | "goal"): XpMessage {
  if (r.already_completed) return { kind: "info", message: `This ${what} was already completed` };
  if (r.xp_awarded > 0) return { kind: "success", message: `+${r.xp_awarded} XP` };
  return { kind: "info", message: `Completed. Daily ${what} XP cap reached (rolling 24 hours), so no XP this time` };
}

/** Explains a workout log result. `today` is the user's local date; `day` is the date that was logged. */
export function describeWorkoutResult(r: { xp_awarded: number; day: string }, durationMin: number, today: string): XpMessage {
  if (r.xp_awarded > 0) return { kind: "success", message: `Workout logged. +${r.xp_awarded} XP` };
  if (r.day !== today) return { kind: "info", message: "Workout logged. Back-dated workouts do not earn XP" };
  if (durationMin < 10) return { kind: "info", message: "Workout logged. Workouts under 10 minutes do not earn XP" };
  return { kind: "info", message: "Workout logged. Daily workout XP cap reached (rolling 24 hours)" };
}
