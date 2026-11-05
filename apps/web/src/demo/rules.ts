/**
 * Catalogs and rules the real database holds, copied here so the demo behaves like the real app.
 * `demo.test.ts` parses the migration SQL and fails if any of these drift from it.
 */

export const XP_RULES: Record<string, { amount: number; daily_cap: number }> = {
  habit: { amount: 10, daily_cap: 200 },
  goal: { amount: 50, daily_cap: 100 },
  workout: { amount: 20, daily_cap: 40 },
  study: { amount: 10, daily_cap: 100 },
  challenge: { amount: 30, daily_cap: 90 },
};

export const BODY_RULES = {
  confirm_days: 3,
  tolerance_kg: 0.5,
  photo_window_hours: 36,
  min_step_kg: 0.5,
  max_step_kg: 5,
  default_step_kg: 1,
  max_milestones: 200,
  min_daily_change_kg: 1.5,
  max_daily_change_pct: 2.5,
  max_total_change_pct: 30,
  min_weigh_ins_for_projection: 4,
  min_projection_span_days: 14,
};

export const CHALLENGES = [
  { key: "week_habits", title: "Habit week", description: "Complete habits (and earn XP for them) on 5 different days this week.", metric: "habit_days", target: 5, sort: 1 },
  { key: "week_workouts", title: "Keep moving", description: "Log 3 workouts of 10+ minutes that earned XP this week.", metric: "workouts", target: 3, sort: 2 },
  { key: "week_focus", title: "Deep focus", description: "Finish focus sessions that earned XP totalling 150 minutes this week.", metric: "focus_minutes", target: 150, sort: 3 },
] as const;

export const ACHIEVEMENTS = [
  { key: "first_habit", title: "First step", description: "Complete a habit.", metric: "habit_completions", threshold: 1 },
  { key: "habits_100", title: "Habit machine", description: "Complete 100 habits.", metric: "habit_completions", threshold: 100 },
  { key: "streak_7", title: "One week strong", description: "Keep a habit going 7 days in a row.", metric: "longest_habit_streak", threshold: 7 },
  { key: "streak_30", title: "Unbreakable", description: "Keep a habit going 30 days in a row.", metric: "longest_habit_streak", threshold: 30 },
  { key: "first_workout", title: "Warm-up", description: "Log a workout.", metric: "workouts", threshold: 1 },
  { key: "workouts_25", title: "Regular", description: "Log 25 workouts.", metric: "workouts", threshold: 25 },
  { key: "first_focus", title: "In the zone", description: "Finish a focus session that earned XP.", metric: "focus_sessions", threshold: 1 },
  { key: "focus_10h", title: "Ten hours deep", description: "Focus for 10 hours in total.", metric: "focus_minutes", threshold: 600 },
  { key: "focus_50h", title: "Scholar", description: "Focus for 50 hours in total.", metric: "focus_minutes", threshold: 3000 },
  { key: "first_goal", title: "Goal getter", description: "Complete a goal.", metric: "goals_completed", threshold: 1 },
  { key: "goals_10", title: "Closer", description: "Complete 10 goals.", metric: "goals_completed", threshold: 10 },
  { key: "xp_400", title: "Level 3", description: "Reach LIFE LEVEL 3 (400 XP).", metric: "total_xp", threshold: 400 },
  { key: "xp_1600", title: "Level 5", description: "Reach LIFE LEVEL 5 (1,600 XP).", metric: "total_xp", threshold: 1600 },
  { key: "xp_8100", title: "Level 10", description: "Reach LIFE LEVEL 10 (8,100 XP).", metric: "total_xp", threshold: 8100 },
  { key: "meals_100", title: "Food diarist", description: "Log 100 foods.", metric: "meals", threshold: 100 },
  { key: "weigh_ins_30", title: "On the scale", description: "Log 30 weigh-ins.", metric: "weigh_ins", threshold: 30 },
  { key: "body_level_2", title: "Body level 2", description: "Unlock a verified weight milestone.", metric: "body_milestones", threshold: 1 },
  { key: "body_level_5", title: "Body level 5", description: "Unlock 4 verified weight milestones.", metric: "body_milestones", threshold: 4 },
  { key: "dsa_50", title: "Problem solver", description: "Solve 50 DSA problems.", metric: "dsa_solved", threshold: 50 },
  { key: "journal_7", title: "Dear diary", description: "Write journal entries on 7 different days.", metric: "journal_days", threshold: 7 },
  { key: "mood_14", title: "Checking in", description: "Log your mood on 14 different days.", metric: "mood_days", threshold: 14 },
  { key: "sleep_14", title: "Sleep tracker", description: "Log 14 nights of sleep.", metric: "sleep_nights", threshold: 14 },
  { key: "challenge_1", title: "Challenger", description: "Claim a weekly challenge.", metric: "challenges_claimed", threshold: 1 },
  { key: "challenge_10", title: "Challenge champion", description: "Claim 10 weekly challenges.", metric: "challenges_claimed", threshold: 10 },
] as const;

type Op = "select" | "insert" | "update" | "delete";
const ALL: Op[] = ["select", "insert", "update", "delete"];

/** What a signed-in client may do to each table directly (everything else goes through the RPCs), as granted in the migrations. */
export const TABLE_PERMISSIONS: Record<string, Op[]> = {
  profiles: ["select", "update"],
  goals: ALL,
  xp_events: ["select"],
  daily_steps: ["select"],
  habits: ["select", "insert", "update"],
  habit_completions: ["select"],
  meal_logs: ALL,
  meal_photos: ALL,
  weight_logs: ["select", "delete"],
  body_measurements: ["select", "delete"],
  workouts: ["select", "delete"],
  body_photos: ALL,
  body_goals: ["select"],
  body_milestones: ["select"],
  subjects: ["select", "insert", "update"],
  study_tasks: ALL,
  focus_sessions: ["select", "delete"],
  dsa_problems: ALL,
  placement_tasks: ALL,
  job_applications: ALL,
  sleep_logs: ["select", "delete"],
  water_logs: ["select", "insert", "delete"],
  routines: ALL,
  routine_steps: ALL,
  routine_checks: ["select", "insert", "delete"],
  mood_logs: ALL,
  journal_entries: ALL,
  care_items: ALL,
  care_logs: ["select", "insert", "delete"],
  challenge_claims: ["select"],
  user_achievements: ["select"],
  foods: ["select"],
  xp_rules: ["select"],
  challenges: ["select"],
  achievements: ["select"],
  body_rules: ["select"],
};

/** Tables whose rows belong to a user (the others are shared catalogs). */
export const USER_TABLES = Object.keys(TABLE_PERMISSIONS).filter((t) => !["foods", "xp_rules", "challenges", "achievements", "body_rules"].includes(t));

export const UNIQUE_KEYS: Record<string, string[]> = {
  placement_tasks: ["user_id", "category", "title"],
  routine_checks: ["step_id", "day"],
  care_logs: ["item_id", "day"],
};

/** Tables that have an `updated_at` the database maintains. */
export const HAS_UPDATED_AT = new Set(["profiles", "meal_logs", "weight_logs", "body_measurements", "job_applications", "journal_entries", "daily_steps", "sleep_logs"]);
