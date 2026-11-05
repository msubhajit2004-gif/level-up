import { XP_RULES } from "./rules";
import { type Env, nowIso, rows } from "./env";
import { demoError, uuid } from "./util";

export type XpRefs = Partial<Record<"habit_completion_id" | "goal_id" | "workout_id" | "focus_session_id" | "challenge_claim_id", string>>;

/**
 * The only writer of xp_events, like the server's award_xp: amounts come from the rules table, the cap is a rolling 24 hours
 * (no timezone input), and one source row can never be paid twice. Returns the XP actually awarded.
 */
export function awardXp(env: Env, source: string, refs: XpRefs = {}, at: Date = env.now()): number {
  const rule = XP_RULES[source];
  if (!rule) throw demoError(`unknown xp source: ${source}`);
  const events = rows(env, "xp_events");
  const since = at.getTime() - 24 * 3_600_000;
  const earned = events.filter((e) => e.source === source && Date.parse(e.created_at) > since).reduce((s, e) => s + e.amount, 0);
  if (earned + rule.amount > rule.daily_cap) return 0;
  for (const [k, v] of Object.entries(refs)) if (v && events.some((e) => e[k] === v)) return 0;
  events.push({ id: uuid(), user_id: env.userId, amount: rule.amount, source, created_at: at.toISOString(), ...refs });
  return rule.amount;
}

export const totalXp = (env: Env): number => rows(env, "xp_events").reduce((s, e) => s + e.amount, 0);
export { nowIso };
