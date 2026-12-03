/**
 * Client for streak and penalty evaluation.
 * Hits the Vercel API Route (/api/streaks/evaluate) which handles external engine delegation
 * or fast, deterministic serverless computation via @levelup/shared.
 */

import {
  evaluateStreakPenalties,
  type PenaltyEvent,
  type PenaltyState,
  type StreakEngineInput,
} from "@levelup/shared";

export type { PenaltyEvent, PenaltyState };
export type StreakInput = StreakEngineInput;

export const STREAK_API_ENDPOINT = "/api/streaks/evaluate";

/**
 * Evaluates streak and goal penalties.
 * First tries the Vercel backend route (/api/streaks/evaluate).
 * Falls back to local deterministic evaluation if offline or in standalone client mode.
 */
export async function evaluateStreaks(input: StreakInput): Promise<PenaltyState> {
  const customUrl = process.env.NEXT_PUBLIC_STREAK_SERVICE_URL?.replace(/\/$/, "");
  const targetUrl = customUrl ? `${customUrl}/v1/evaluate` : STREAK_API_ENDPOINT;

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);

  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: ctl.signal,
    });

    if (res.ok) {
      return (await res.json()) as PenaltyState;
    }
  } catch {
    // If API route or external service is unreachable, compute directly using the verified pure engine
    return evaluateStreakPenalties(input);
  } finally {
    clearTimeout(timer);
  }

  // If response was not ok, fall back to native engine
  return evaluateStreakPenalties(input);
}
