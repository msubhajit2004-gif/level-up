/** Client for the local Rust streak engine (services/streak-engine). It holds no data: we send ours, it sends the verdict back. */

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
  events: PenaltyEvent[];
}

export interface StreakInput {
  today: string;
  habits: { id: string; title: string }[];
  completions: { habit_id: string; day: string }[];
  goals: { id: string; title: string; target_date: string | null; completed_at: string | null }[];
}

export const STREAK_SERVICE_URL = (process.env.NEXT_PUBLIC_STREAK_SERVICE_URL ?? "http://127.0.0.1:8787").replace(/\/$/, "");

/** Throws when the service is not running or rejects the request; callers treat that as "engine offline". */
export async function evaluateStreaks(input: StreakInput): Promise<PenaltyState> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetch(`${STREAK_SERVICE_URL}/v1/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`Streak engine answered ${res.status}`);
    return (await res.json()) as PenaltyState;
  } finally {
    clearTimeout(timer);
  }
}
