import type { WeighInStatus } from "@levelup/shared";
import { BODY_RULES } from "./rules";
import { type Env, dayDiff, nowIso, rows, userTz } from "./env";
import { demoError, localDay, uuid, type Row } from "./util";

export const activeBodyGoal = (env: Env): Row | undefined => rows(env, "body_goals").find((g) => !g.archived_at);

/**
 * Port of weighin_verification(): a weigh-in counts toward BODY LEVEL only when it was recorded within a day of its date
 * (contemporaneous), has a photo for that day taken within 36 hours of it, and a later contemporaneous weigh-in at least
 * 3 days after it confirms it (not more than 0.5 kg the wrong way).
 */
export function weighInVerification(env: Env): WeighInStatus[] {
  const g = activeBodyGoal(env);
  if (!g) return [];
  const r = BODY_RULES;
  const tz = userTz(env);
  const photos = rows(env, "body_photos");
  const w = rows(env, "weight_logs")
    .filter((l) => Date.parse(l.updated_at) >= Date.parse(g.created_at))
    .map((l) => ({ l, contemporaneous: Math.abs(dayDiff(l.day, localDay(l.updated_at, tz))) <= 1 }));
  const confirmMs = r.confirm_days * 86_400_000;

  return w
    .map(({ l, contemporaneous }) => {
      const t = Date.parse(l.updated_at);
      const hasPhoto = photos.some((p) => p.day === l.day && Math.abs(Date.parse(p.created_at) - t) <= r.photo_window_hours * 3_600_000);
      const confirmed = w.some(
        (c) =>
          c.contemporaneous &&
          Date.parse(c.l.updated_at) >= t + confirmMs &&
          (g.direction === "loss" ? c.l.weight_kg <= l.weight_kg + r.tolerance_kg : c.l.weight_kg >= l.weight_kg - r.tolerance_kg),
      );
      const status: WeighInStatus["status"] = !contemporaneous ? "backdated" : !hasPhoto ? "needs_photo" : !confirmed ? "awaiting_confirmation" : "verified";
      return {
        weight_log_id: l.id,
        day: l.day,
        weight_kg: l.weight_kg,
        recorded_at: l.updated_at,
        contemporaneous,
        has_photo: hasPhoto,
        confirmed,
        confirm_after: new Date(t + confirmMs).toISOString(),
        status,
      } satisfies WeighInStatus;
    })
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
    .slice(0, 400);
}

/** Port of refresh_body_milestones(): unlocks every milestone up to the best VERIFIED weight. Existing ones are never removed. */
export function refreshBodyMilestones(env: Env): void {
  const g = activeBodyGoal(env);
  if (!g) return;
  const sign = g.direction === "loss" ? 1 : -1;
  const best = weighInVerification(env)
    .filter((v) => v.status === "verified")
    .sort((a, b) => sign * a.weight_kg - sign * b.weight_kg || (a.day < b.day ? -1 : 1))[0];
  if (!best) return;
  const maxK = Math.floor(Math.abs(g.target_weight_kg - g.start_weight_kg) / g.step_kg);
  const moved = g.direction === "loss" ? g.start_weight_kg - best.weight_kg : best.weight_kg - g.start_weight_kg;
  const reached = Math.floor(Math.max(0, moved) / g.step_kg);
  const ms = rows(env, "body_milestones");
  for (let k = 1; k <= Math.min(maxK, reached); k++) {
    if (ms.some((m) => m.goal_id === g.id && m.k === k)) continue;
    ms.push({
      id: uuid(),
      goal_id: g.id,
      user_id: env.userId,
      k,
      weight_kg: Math.round((g.direction === "loss" ? g.start_weight_kg - k * g.step_kg : g.start_weight_kg + k * g.step_kg) * 100) / 100,
      unlocked_at: nowIso(env),
      evidence_weight_log_id: best.weight_log_id,
    });
  }
}

export function archiveActiveBodyGoal(env: Env): void {
  const g = activeBodyGoal(env);
  if (!g) return;
  g.archived_at = nowIso(env);
  g.final_level = 1 + rows(env, "body_milestones").filter((m) => m.goal_id === g.id).length;
}

export { demoError };
