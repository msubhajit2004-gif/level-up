import { addDays } from "@levelup/shared";
import { ACHIEVEMENTS, BODY_RULES, CHALLENGES, XP_RULES } from "./rules";
import { activeBodyGoal, archiveActiveBodyGoal, refreshBodyMilestones, weighInVerification } from "./body";
import { deleteUser, setSession } from "./db";
import { type Env, dayDiff, nowIso, profile, rows, today, touch, userTz } from "./env";
import { searchFoodsDemo } from "./foods";
import { awardXp, totalXp } from "./xp";
import { demoError, isNull, localDay, mondayOf, uuid, type Row } from "./util";

// Ports of the database's client-callable functions (migrations 0003-0008). Each one throws the same message the real function
// raises, so the app shows the same errors. The demo-only difference is documented on start_focus_session.

type Args = Record<string, unknown>;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const r1 = (x: number) => Math.round(x * 10) / 10;

function range(v: unknown, min: number, max: number, what: string): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw demoError(`new row violates check constraint: ${what}`, "23514");
  return v;
}
function checkDay(env: Env, day: unknown): string {
  const t = today(env);
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw demoError("invalid date", "22007");
  if (dayDiff(t, day) > 1 || dayDiff(t, day) < -365) throw demoError("date is out of range", "22008");
  return day;
}

// ---------------------------------------------------------------- habits, goals, XP
function completeHabit(env: Env, a: Args) {
  const h = rows(env, "habits").find((x) => x.id === a.p_habit_id);
  if (!h) throw demoError("habit not found", "P0002");
  if (h.archived_at) throw demoError("habit is archived", "22023");
  const day = today(env);
  const comps = rows(env, "habit_completions");
  if (comps.some((c) => c.habit_id === h.id && c.day === day)) return { already_completed: true, xp_awarded: 0, day };
  const c = { id: uuid(), habit_id: h.id, user_id: env.userId, day, created_at: nowIso(env) };
  comps.push(c);
  return { already_completed: false, xp_awarded: awardXp(env, "habit", { habit_completion_id: c.id }), day };
}

function uncompleteHabit(env: Env, a: Args) {
  if (!rows(env, "habits").some((x) => x.id === a.p_habit_id)) throw demoError("habit not found", "P0002");
  const comps = rows(env, "habit_completions");
  const i = comps.findIndex((c) => c.habit_id === a.p_habit_id && c.day === today(env));
  if (i < 0) return { uncompleted: false };
  const [gone] = comps.splice(i, 1);
  const ev = rows(env, "xp_events");
  const left = ev.filter((e) => e.habit_completion_id !== gone.id); // un-completing removes the XP it earned
  ev.length = 0;
  ev.push(...left);
  return { uncompleted: true };
}

function completeGoal(env: Env, a: Args) {
  const g = rows(env, "goals").find((x) => x.id === a.p_goal_id);
  if (!g) throw demoError("goal not found", "P0002");
  if (g.completed_at) return { already_completed: true, xp_awarded: 0 };
  g.completed_at = nowIso(env);
  return { already_completed: false, xp_awarded: awardXp(env, "goal", { goal_id: g.id }) };
}

function setTimezone(env: Env, a: Args) {
  const tz = String(a.p_tz ?? "");
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    throw demoError(`unknown time zone: ${tz}`, "22023");
  }
  profile(env).timezone = tz;
  return null;
}

// ---------------------------------------------------------------- steps
function logStepsManual(env: Env, a: Args) {
  const t = today(env);
  const day = String(a.p_day ?? "");
  if (!day || dayDiff(t, day) > 0 || dayDiff(t, day) < -6) throw demoError("Steps can only be logged for today and the previous 6 days", "22008");
  const steps = range(a.p_steps, 0, 200000, "steps");
  const list = rows(env, "daily_steps");
  const cur = list.find((s) => s.day === day);
  if (cur?.source === "health_connect") throw demoError("Steps for that day are synced from Health Connect and cannot be edited", "55000");
  if (cur) Object.assign(cur, { steps, updated_at: nowIso(env) });
  else list.push({ user_id: env.userId, day, steps, source: "manual", updated_at: nowIso(env) });
  return null;
}

function syncHealthSteps(env: Env, a: Args) {
  const days = a.p_days as string[] | null, steps = a.p_steps as number[] | null;
  if (!days || !steps || days.length !== steps.length) throw demoError("days and steps must be lists of the same length", "22023");
  if (days.length === 0) return 0;
  if (days.length > 31) throw demoError("at most 31 days can be synced at once", "22023");
  const t = today(env);
  if (days.some((d) => !d || dayDiff(t, d) > 0 || dayDiff(t, d) < -30)) throw demoError("days must be within the last 30 days (up to today)", "22008");
  if (steps.some((s) => typeof s !== "number" || s < 0 || s > 200000)) throw demoError("steps must be between 0 and 200000", "22003");
  if (new Set(days).size !== days.length) throw demoError("each day may appear only once in a sync", "22023");
  const list = rows(env, "daily_steps");
  days.forEach((day, i) => {
    const cur = list.find((s) => s.day === day);
    if (cur) Object.assign(cur, { steps: steps[i], source: "health_connect", updated_at: nowIso(env) });
    else list.push({ user_id: env.userId, day, steps: steps[i], source: "health_connect", updated_at: nowIso(env) });
  });
  profile(env).health_synced_at = nowIso(env);
  return days.length;
}

// ---------------------------------------------------------------- fitness
function logWorkout(env: Env, a: Args) {
  const t = today(env);
  const d = (a.p_day as string | null) ?? t;
  if (dayDiff(t, d) > 0 || dayDiff(t, d) < -30) throw demoError("date is out of range", "22008");
  const list = rows(env, "workouts");
  if (list.filter((w) => w.day === d).length >= 10) throw demoError("daily limit of 10 workouts reached", "23514");
  const kind = String(a.p_kind ?? "");
  if (!["strength", "cardio", "sport", "flexibility", "other"].includes(kind)) throw demoError("new row violates check constraint: kind", "23514");
  const title = String(a.p_title ?? "").trim();
  if (title.length < 1 || title.length > 80) throw demoError("new row violates check constraint: title", "23514");
  const duration = range(a.p_duration_min, 1, 600, "duration_min");
  const notes = String(a.p_notes ?? "").trim() || null;
  if (notes && notes.length > 500) throw demoError("new row violates check constraint: notes", "23514");
  const w = { id: uuid(), user_id: env.userId, day: d, kind, title, duration_min: duration, notes, created_at: nowIso(env) };
  list.push(w);
  const awarded = d === t && duration >= 10 ? awardXp(env, "workout", { workout_id: w.id }) : 0;
  return { workout_id: w.id, xp_awarded: awarded, day: d };
}

// ---------------------------------------------------------------- body
function logWeight(env: Env, a: Args) {
  const day = checkDay(env, a.p_day);
  const kg = range(a.p_weight_kg, 20, 500, "weight_kg");
  const list = rows(env, "weight_logs");
  const prev = list.filter((l) => l.day < day).sort((x, y) => (x.day < y.day ? 1 : -1))[0];
  const next = list.filter((l) => l.day > day).sort((x, y) => (x.day < y.day ? -1 : 1))[0];
  for (const nb of [prev, next]) {
    if (!nb) continue;
    const allowed = Math.min(
      (nb.weight_kg * BODY_RULES.max_total_change_pct) / 100,
      Math.max(BODY_RULES.min_daily_change_kg, (nb.weight_kg * BODY_RULES.max_daily_change_pct) / 100) * Math.max(1, Math.abs(dayDiff(nb.day, day))),
    );
    if (Math.abs(kg - nb.weight_kg) > allowed) {
      throw demoError(`That is ${r1(Math.abs(kg - nb.weight_kg))} kg from your weigh-in of ${nb.weight_kg} kg on ${nb.day}. Please check the number`, "23514");
    }
  }
  const now = nowIso(env);
  const cur = list.find((l) => l.day === day);
  const value = Math.round(kg * 100) / 100;
  if (cur) {
    if (cur.weight_kg === value) return null; // unchanged: keeps its original recording time
    Object.assign(cur, { weight_kg: value, updated_at: now });
  } else list.push({ id: uuid(), user_id: env.userId, day, weight_kg: value, source: "manual", created_at: now, updated_at: now });
  refreshBodyMilestones(env);
  return null;
}

function logMeasurements(env: Env, a: Args) {
  const day = checkDay(env, a.p_day);
  const v = { waist_cm: a.p_waist, chest_cm: a.p_chest, hips_cm: a.p_hips, arm_cm: a.p_arm, thigh_cm: a.p_thigh, neck_cm: a.p_neck } as Row;
  const given = Object.values(v).filter((x) => !isNull(x));
  if (given.length < 1) throw demoError("new row violates check constraint: at least one measurement is required", "23514");
  for (const x of given) range(x, 5, 300, "measurement");
  const list = rows(env, "body_measurements");
  const row = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, isNull(x) ? null : Math.round((x as number) * 10) / 10]));
  const cur = list.find((m) => m.day === day);
  if (cur) Object.assign(cur, row, { updated_at: nowIso(env) });
  else list.push({ id: uuid(), user_id: env.userId, day, ...row, source: "manual", created_at: nowIso(env), updated_at: nowIso(env) });
  return null;
}

function setBodyGoal(env: Env, a: Args) {
  const prof = profile(env);
  const step = (a.p_step_kg as number | null) ?? BODY_RULES.default_step_kg;
  if (step < BODY_RULES.min_step_kg || step > BODY_RULES.max_step_kg) throw demoError(`milestone step must be between ${BODY_RULES.min_step_kg} and ${BODY_RULES.max_step_kg} kg`, "22023");
  const tz = userTz(env);
  const now = env.now().getTime();
  const start = rows(env, "weight_logs")
    .filter((l) => Date.parse(l.updated_at) > now - 72 * HOUR && Math.abs(dayDiff(l.day, localDay(l.updated_at, tz))) <= 1)
    .sort((x, y) => (x.updated_at < y.updated_at ? 1 : -1))[0];
  if (!start) throw demoError("Log your weight today first: a goal starts from a weigh-in recorded in the last 3 days", "55000");
  const target = a.p_target_kg as number | null;
  if (target == null || Math.abs(target - start.weight_kg) < step) throw demoError(`target must differ from your current weight by at least one step (${step} kg)`, "22023");
  if (Math.floor(Math.abs(target - start.weight_kg) / step) > BODY_RULES.max_milestones) throw demoError("too many milestones: choose a larger step or a nearer target", "22023");
  range(target, 40, 300, "target_weight_kg");
  if (target < start.weight_kg) {
    if (prof.height_cm == null || prof.birth_year == null) throw demoError("Add your height and birth year (About you) before setting a weight-loss goal", "55000");
    const age = Number(localDay(env.now(), tz).slice(0, 4)) - prof.birth_year;
    if (age < 18) throw demoError("Weight-loss goals are only available to adults", "55000");
    if (target / Math.pow(prof.height_cm / 100, 2) < 18.5) throw demoError("That target would put your BMI below 18.5. Choose a higher target", "22023");
  }
  archiveActiveBodyGoal(env);
  const g = {
    id: uuid(), user_id: env.userId, start_weight_kg: start.weight_kg, target_weight_kg: target, step_kg: step, start_day: start.day,
    direction: target < start.weight_kg ? "loss" : "gain", created_at: nowIso(env), archived_at: null, final_level: null,
  };
  rows(env, "body_goals").push(g);
  return { goal_id: g.id, start_weight_kg: g.start_weight_kg };
}

// ---------------------------------------------------------------- academics
/**
 * DEMO-ONLY DIFFERENCE: a real session needs the full planned time. Waiting 25 minutes would make the preview unusable, so a demo
 * session starts with about 10 seconds left. Everything else (95% rule, XP only for 15+ minute sessions, caps) is unchanged.
 */
function startFocusSession(env: Env, a: Args) {
  const planned = a.p_planned_minutes as number;
  if (planned == null || planned < 5 || planned > 120) throw demoError("planned minutes must be between 5 and 120", "22023");
  const list = rows(env, "focus_sessions");
  const now = env.now().getTime();
  for (const s of list) if (!s.completed_at && !s.abandoned_at && Date.parse(s.started_at) < now - s.planned_minutes * 60_000 - 10 * 60_000) s.abandoned_at = nowIso(env);
  if (list.some((s) => !s.completed_at && !s.abandoned_at)) throw demoError("You already have a focus session in progress", "55000");
  if (a.p_subject_id && !rows(env, "subjects").some((s) => s.id === a.p_subject_id)) throw demoError("insert violates foreign key constraint (subject)", "23503");
  if (a.p_task_id && !rows(env, "study_tasks").some((s) => s.id === a.p_task_id)) throw demoError("insert violates foreign key constraint (task)", "23503");
  const s = {
    id: uuid(), user_id: env.userId, subject_id: a.p_subject_id ?? null, task_id: a.p_task_id ?? null, planned_minutes: planned,
    started_at: new Date(now - planned * 60_000 + 10_000).toISOString(), completed_at: null, abandoned_at: null, credited_minutes: null,
  };
  list.push(s);
  return { id: s.id, started_at: s.started_at, planned_minutes: planned };
}

function completeFocusSession(env: Env, a: Args) {
  const s = rows(env, "focus_sessions").find((x) => x.id === a.p_id);
  if (!s) throw demoError("session not found", "P0002");
  if (s.completed_at) return { already_completed: true, xp_awarded: 0, credited_minutes: s.credited_minutes, late: false };
  if (s.abandoned_at) throw demoError("this session was abandoned", "55000");
  const elapsed = (env.now().getTime() - Date.parse(s.started_at)) / 1000;
  if (elapsed < s.planned_minutes * 60 * 0.95) throw demoError(`too early: ${Math.ceil(s.planned_minutes * 60 * 0.95 - elapsed)} more seconds to go`, "55000");
  const late = elapsed > s.planned_minutes * 60 + 600;
  s.completed_at = nowIso(env);
  s.credited_minutes = s.planned_minutes;
  const xp = !late && s.planned_minutes >= 15 ? awardXp(env, "study", { focus_session_id: s.id }) : 0;
  return { already_completed: false, xp_awarded: xp, credited_minutes: s.planned_minutes, late };
}

function abandonFocusSession(env: Env, a: Args) {
  const s = rows(env, "focus_sessions").find((x) => x.id === a.p_id);
  if (!s) throw demoError("session not found", "P0002");
  if (!s.completed_at && !s.abandoned_at) s.abandoned_at = nowIso(env);
  return null;
}

function focusMinutesByDay(env: Env, a: Args) {
  const n = Math.min(Math.max((a.p_days as number) ?? 14, 1), 90);
  const since = env.now().getTime() - (n + 1) * DAY;
  const tz = userTz(env);
  const by = new Map<string, number>();
  for (const s of rows(env, "focus_sessions")) {
    if (!s.completed_at || Date.parse(s.completed_at) <= since) continue;
    const d = localDay(s.completed_at, tz);
    by.set(d, (by.get(d) ?? 0) + (s.credited_minutes ?? 0));
  }
  return [...by].sort(([x], [y]) => (x < y ? -1 : 1)).map(([day, minutes]) => ({ day, minutes }));
}

function dsaSummary(env: Env) {
  const by = new Map<string, Row>();
  for (const p of rows(env, "dsa_problems")) {
    const k = `${p.topic}|${p.difficulty}|${p.status}`;
    const cur = by.get(k) ?? { topic: p.topic, difficulty: p.difficulty, status: p.status, n: 0 };
    cur.n++;
    by.set(k, cur);
  }
  return [...by.values()];
}

// ---------------------------------------------------------------- lifestyle
function logSleep(env: Env, a: Args) {
  const slept = Date.parse(String(a.p_slept_at)), woke = Date.parse(String(a.p_woke_at));
  if (!Number.isFinite(slept) || !Number.isFinite(woke) || woke <= slept) throw demoError("wake-up time must be after bedtime", "22023");
  if (woke - slept < 15 * 60_000 || woke - slept > 20 * HOUR) throw demoError("sleep must be between 15 minutes and 20 hours", "22023");
  const now = env.now().getTime();
  if (woke > now + 10 * 60_000) throw demoError("wake-up time cannot be in the future", "22008");
  if (woke < now - 30 * DAY) throw demoError("sleep can only be logged for the last 30 days", "22008");
  const q = a.p_quality as number | null;
  if (q != null && (q < 1 || q > 5)) throw demoError("quality must be 1 to 5", "22023");
  const day = localDay(new Date(woke), userTz(env));
  const list = rows(env, "sleep_logs");
  const row = { slept_at: new Date(slept).toISOString(), woke_at: new Date(woke).toISOString(), quality: q ?? null, duration_min: Math.round((woke - slept) / 60_000), updated_at: nowIso(env) };
  const cur = list.find((s) => s.day === day);
  if (cur) Object.assign(cur, row);
  else list.push({ id: uuid(), user_id: env.userId, day, ...row, created_at: nowIso(env) });
  return null;
}

function waterByDay(env: Env, a: Args) {
  const n = Math.min(Math.max((a.p_days as number) ?? 7, 1), 90);
  const t = today(env);
  const by = new Map<string, number>();
  for (const w of rows(env, "water_logs")) if (dayDiff(w.day, t) < n) by.set(w.day, (by.get(w.day) ?? 0) + w.ml);
  return [...by].sort(([x], [y]) => (x < y ? -1 : 1)).map(([day, ml]) => ({ day, ml }));
}

function moodByDay(env: Env, a: Args) {
  const n = Math.min(Math.max((a.p_days as number) ?? 14, 1), 365);
  const t = today(env);
  const by = new Map<string, number[]>();
  for (const m of rows(env, "mood_logs")) if (dayDiff(m.day, t) < n) by.set(m.day, [...(by.get(m.day) ?? []), m.mood]);
  return [...by]
    .sort(([x], [y]) => (x < y ? -1 : 1))
    .map(([day, v]) => ({ day, avg_mood: Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100, n: v.length }));
}

function careLastDone(env: Env) {
  const by = new Map<string, string>();
  for (const l of rows(env, "care_logs")) if (!by.has(l.item_id) || by.get(l.item_id)! < l.day) by.set(l.item_id, l.day);
  return [...by].map(([item_id, last_day]) => ({ item_id, last_day }));
}

// ---------------------------------------------------------------- challenges, achievements, activity
function challengeProgress(env: Env, metric: string, week: string): number {
  const ev = rows(env, "xp_events");
  const inWeek = (d: string) => d >= week && d <= addDays(week, 6);
  if (metric === "habit_days") {
    const paid = new Set(ev.map((e) => e.habit_completion_id).filter(Boolean));
    return new Set(rows(env, "habit_completions").filter((c) => paid.has(c.id) && inWeek(c.day)).map((c) => c.day)).size;
  }
  if (metric === "workouts") {
    const paid = new Set(ev.map((e) => e.workout_id).filter(Boolean));
    return rows(env, "workouts").filter((w) => paid.has(w.id) && inWeek(w.day)).length;
  }
  if (metric === "focus_minutes") {
    const paid = new Set(ev.map((e) => e.focus_session_id).filter(Boolean));
    const tz = userTz(env);
    return rows(env, "focus_sessions")
      .filter((s) => paid.has(s.id) && s.completed_at && inWeek(localDay(s.completed_at, tz)))
      .reduce((sum, s) => sum + (s.credited_minutes ?? 0), 0);
  }
  return 0;
}

function getChallenges(env: Env) {
  const week = mondayOf(today(env));
  const claims = rows(env, "challenge_claims");
  return CHALLENGES.map((c) => ({
    key: c.key, title: c.title, description: c.description, target: c.target,
    progress: challengeProgress(env, c.metric, week), xp: XP_RULES.challenge.amount,
    week_start: week, week_end: addDays(week, 6),
    claimed: claims.some((x) => x.challenge_key === c.key && x.week_start === week),
  }));
}

function claimChallenge(env: Env, a: Args) {
  const c = CHALLENGES.find((x) => x.key === a.p_key);
  if (!c) throw demoError("challenge not found", "P0002");
  const week = mondayOf(today(env));
  if (challengeProgress(env, c.metric, week) < c.target) throw demoError("This challenge is not complete yet", "55000");
  const claims = rows(env, "challenge_claims");
  if (claims.some((x) => x.challenge_key === c.key && x.week_start === week)) return { already_claimed: true, xp_awarded: 0 };
  const claim = { id: uuid(), user_id: env.userId, challenge_key: c.key, week_start: week, created_at: nowIso(env) };
  claims.push(claim);
  return { already_claimed: false, xp_awarded: awardXp(env, "challenge", { challenge_claim_id: claim.id }) };
}

export function achievementMetrics(env: Env): Record<string, number> {
  const ev = rows(env, "xp_events");
  const comps = rows(env, "habit_completions");
  const byHabit = new Map<string, string[]>();
  for (const c of comps) byHabit.set(c.habit_id, [...(byHabit.get(c.habit_id) ?? []), c.day]);
  let longest = 0;
  for (const days of byHabit.values()) {
    const sorted = [...new Set(days)].sort();
    let run = 0;
    sorted.forEach((d, i) => {
      run = i > 0 && dayDiff(sorted[i - 1], d) === 1 ? run + 1 : 1;
      longest = Math.max(longest, run);
    });
  }
  const paidFocus = new Set(ev.map((e) => e.focus_session_id).filter(Boolean));
  const activeGoal = activeBodyGoal(env);
  const sessions = rows(env, "focus_sessions");
  return {
    habit_completions: comps.length,
    longest_habit_streak: longest,
    workouts: rows(env, "workouts").length,
    focus_sessions: sessions.filter((s) => paidFocus.has(s.id)).length,
    focus_minutes: sessions.filter((s) => s.completed_at).reduce((s, x) => s + (x.credited_minutes ?? 0), 0),
    goals_completed: rows(env, "goals").filter((g) => g.completed_at).length,
    total_xp: totalXp(env),
    meals: rows(env, "meal_logs").length,
    weigh_ins: rows(env, "weight_logs").length,
    body_milestones: activeGoal ? rows(env, "body_milestones").filter((m) => m.goal_id === activeGoal.id).length : 0,
    dsa_solved: rows(env, "dsa_problems").filter((p) => p.status === "solved").length,
    journal_days: new Set(rows(env, "journal_entries").map((j) => j.day)).size,
    mood_days: new Set(rows(env, "mood_logs").map((m) => m.day)).size,
    sleep_nights: rows(env, "sleep_logs").length,
    challenges_claimed: rows(env, "challenge_claims").length,
  };
}

function getAchievements(env: Env) {
  const m = achievementMetrics(env);
  const unlocked = rows(env, "user_achievements");
  return ACHIEVEMENTS.map((a) => ({
    key: a.key, title: a.title, description: a.description, threshold: a.threshold,
    value: m[a.metric] ?? 0, unlocked_at: unlocked.find((u) => u.key === a.key)?.unlocked_at ?? null,
  }));
}

export function refreshAchievements(env: Env, at: Date = env.now()): string[] {
  const m = achievementMetrics(env);
  const unlocked = rows(env, "user_achievements");
  const fresh: string[] = [];
  for (const a of ACHIEVEMENTS) {
    if ((m[a.metric] ?? 0) >= a.threshold && !unlocked.some((u) => u.key === a.key)) {
      unlocked.push({ user_id: env.userId, key: a.key, unlocked_at: at.toISOString() });
      fresh.push(a.key);
    }
  }
  return fresh.sort();
}

function dailyActivity(env: Env, a: Args) {
  const n = Math.min(Math.max((a.p_days as number) ?? 30, 1), 180);
  const t = today(env), tz = userTz(env);
  const sinceMs = env.now().getTime() - (n + 1) * DAY;
  const recent = (d: string) => dayDiff(d, t) < n;
  const tally = <T,>(list: T[], day: (x: T) => string, val: (x: T) => number) => {
    const m = new Map<string, number>();
    for (const x of list) m.set(day(x), (m.get(day(x)) ?? 0) + val(x));
    return m;
  };
  const hab = tally(rows(env, "habit_completions").filter((c) => recent(c.day)), (c) => c.day, () => 1);
  const wk = tally(rows(env, "workouts").filter((w) => recent(w.day)), (w) => w.day, () => 1);
  const foc = tally(rows(env, "focus_sessions").filter((s) => s.completed_at && Date.parse(s.completed_at) > sinceMs), (s) => localDay(s.completed_at, tz), (s) => s.credited_minutes ?? 0);
  const ml = tally(rows(env, "meal_logs").filter((m) => recent(m.day)), (m) => m.day, (m) => m.kcal);
  const wt = tally(rows(env, "water_logs").filter((w) => recent(w.day)), (w) => w.day, (w) => w.ml);
  const sl = tally(rows(env, "sleep_logs").filter((s) => recent(s.day)), (s) => s.day, (s) => s.duration_min);
  const xp = tally(rows(env, "xp_events").filter((e) => Date.parse(e.created_at) > sinceMs), (e) => localDay(e.created_at, tz), (e) => e.amount);
  const moods = new Map<string, number[]>();
  for (const m of rows(env, "mood_logs")) if (recent(m.day)) moods.set(m.day, [...(moods.get(m.day) ?? []), m.mood]);
  const steps = new Map(rows(env, "daily_steps").filter((s) => recent(s.day)).map((s) => [s.day, s.steps as number]));
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(t, -(n - 1 - i));
    const mv = moods.get(day);
    return {
      day, habits_done: hab.get(day) ?? 0, workouts: wk.get(day) ?? 0, focus_minutes: foc.get(day) ?? 0,
      meals_kcal: Math.round((ml.get(day) ?? 0) * 10) / 10, water_ml: wt.get(day) ?? 0, sleep_min: sl.get(day) ?? 0,
      mood_avg: mv ? Math.round((mv.reduce((s, x) => s + x, 0) / mv.length) * 100) / 100 : null,
      steps: steps.get(day) ?? null, xp: xp.get(day) ?? 0,
    };
  });
}

function deleteMyAccount(env: Env, a: Args) {
  if (a.p_confirm !== "DELETE MY ACCOUNT") throw demoError("type DELETE MY ACCOUNT to confirm", "22023");
  deleteUser(env.userId);
  setSession(null);
  return null;
}

// ---------------------------------------------------------------- dispatch
const HANDLERS: Record<string, (env: Env, a: Args) => unknown | Promise<unknown>> = {
  complete_habit: completeHabit,
  uncomplete_habit: uncompleteHabit,
  complete_goal: completeGoal,
  get_total_xp: (env) => totalXp(env),
  set_timezone: setTimezone,
  log_steps_manual: logStepsManual,
  sync_health_steps: syncHealthSteps,
  log_workout: logWorkout,
  log_weight: logWeight,
  log_measurements: logMeasurements,
  set_body_goal: setBodyGoal,
  archive_body_goal: (env) => (archiveActiveBodyGoal(env), null),
  get_weighin_status: (env) => weighInVerification(env),
  search_foods: (_env, a) => searchFoodsDemo(String(a.p_query ?? ""), (a.p_limit as number) ?? 25),
  start_focus_session: startFocusSession,
  complete_focus_session: completeFocusSession,
  abandon_focus_session: abandonFocusSession,
  focus_minutes_by_day: focusMinutesByDay,
  dsa_summary: dsaSummary,
  log_sleep: logSleep,
  water_by_day: waterByDay,
  mood_by_day: moodByDay,
  care_last_done: careLastDone,
  get_challenges: getChallenges,
  claim_challenge: claimChallenge,
  get_achievements: getAchievements,
  refresh_achievements: (env) => refreshAchievements(env),
  get_daily_activity: dailyActivity,
  delete_my_account: deleteMyAccount,
};
export const DEMO_RPC_NAMES = Object.keys(HANDLERS);

export async function callRpc(env: Env | null, name: string, args: Args = {}) {
  try {
    if (!env) throw demoError("not authenticated", "42501");
    const fn = HANDLERS[name];
    if (!fn) throw demoError(`Could not find the function public.${name} in the schema cache`, "PGRST202");
    const data = await fn(env, args);
    touch(env);
    return { data: data ?? null, error: null, count: null, status: 200 };
  } catch (e) {
    if (e && typeof e === "object" && "code" in e && "message" in e) return { data: null, error: e as ReturnType<typeof demoError>, count: null, status: 400 };
    throw e;
  }
}
