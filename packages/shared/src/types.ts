export interface Profile {
  id: string;
  display_name: string;
  daily_step_goal: number;
  daily_calorie_goal: number | null;
  daily_water_goal_ml: number | null;
  height_cm: number | null;
  sex: Sex | null;
  birth_year: number | null;
  activity_level: ActivityLevel | null;
  timezone: string;
  health_synced_at: string | null;
  created_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  target_date: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface Habit {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  archived_at: string | null;
}

export interface HabitCompletion {
  habit_id: string;
  day: string;
}

export interface HabitStatus {
  habit: Habit;
  doneToday: boolean;
  streak: number;
}

export interface XpRule {
  source: string;
  amount: number;
  daily_cap: number;
}

export interface DailySteps {
  user_id: string;
  day: string;
  steps: number;
  source: string;
}

export interface DashboardData {
  profile: Profile | null;
  /** The user's local date (YYYY-MM-DD) in their stored timezone. */
  today: string;
  totalXp: number;
  habits: HabitStatus[];
  activeGoals: Goal[];
  completedGoalsCount: number;
  bodyLevel: BodyLevelInfo | null;
  todayNutrition: NutritionTotals;
  latestWeight: { day: string; weight_kg: number } | null;
  todaySteps: number | null;
  /** Where today's steps came from; Health Connect entries cannot be edited by hand. */
  todayStepsSource: "manual" | "health_connect" | null;
  weekSteps: { day: string; steps: number }[];
}

export type MealType = "breakfast" | "lunch" | "dinner" | "snack";
export type WorkoutKind = "strength" | "cardio" | "sport" | "flexibility" | "other";

/** A real USDA food entry; nutrition is per 100 g. */
export interface Food {
  fdc_id: number;
  description: string;
  category: string | null;
  kcal_100g: number;
  protein_100g: number;
  carbs_100g: number;
  fat_100g: number;
  fiber_100g: number | null;
}

/** Nutrition values are snapshotted by the database from `foods`; clients never supply them. */
export interface MealLog {
  id: string;
  user_id: string;
  day: string;
  meal_type: MealType;
  food_id: number;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  created_at: string;
  foods?: { description: string } | null;
}

export interface MealPhoto {
  id: string;
  user_id: string;
  day: string;
  meal_type: MealType | null;
  storage_path: string;
  caption: string | null;
  created_at: string;
}

export interface WeightLog {
  id: string;
  day: string;
  weight_kg: number;
  created_at: string;
}

export interface BodyMeasurement {
  id: string;
  day: string;
  waist_cm: number | null;
  chest_cm: number | null;
  hips_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  neck_cm: number | null;
}

export interface Workout {
  id: string;
  day: string;
  kind: WorkoutKind;
  title: string;
  duration_min: number;
  notes: string | null;
  created_at: string;
}

export interface NutritionTotals {
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  entries: number;
}

export type Sex = "female" | "male";
export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type BodyPose = "front" | "side" | "back";
export type WeighInStatusKind = "backdated" | "needs_photo" | "awaiting_confirmation" | "verified";

export interface BodyGoal {
  id: string;
  start_weight_kg: number;
  target_weight_kg: number;
  step_kg: number;
  start_day: string;
  direction: "loss" | "gain";
  created_at: string;
  archived_at: string | null;
  final_level: number | null;
}

export interface BodyMilestone {
  k: number;
  weight_kg: number;
  unlocked_at: string;
}

export interface BodyPhoto {
  id: string;
  day: string;
  pose: BodyPose;
  storage_path: string;
  note: string | null;
  created_at: string;
}

/** One weigh-in's verification state, computed by the database (the single source of truth). */
export interface WeighInStatus {
  weight_log_id: string;
  day: string;
  weight_kg: number;
  recorded_at: string;
  contemporaneous: boolean;
  has_photo: boolean;
  confirmed: boolean;
  confirm_after: string;
  status: WeighInStatusKind;
}

export interface BodyRules {
  confirm_days: number;
  tolerance_kg: number;
  photo_window_hours: number;
  min_step_kg: number;
  max_step_kg: number;
  default_step_kg: number;
  max_milestones: number;
  min_weigh_ins_for_projection: number;
  min_projection_span_days: number;
}

export interface BodyLevelInfo {
  level: number;
  maxLevel: number;
  unlocked: number;
  goal: BodyGoal;
  /** Weight that unlocks the next level, or null when every milestone is unlocked. */
  nextMilestoneKg: number | null;
}

// ---------------------------------------------------------------- Phase 5

export type DsaPlatform = "leetcode" | "codeforces" | "hackerrank" | "geeksforgeeks" | "codechef" | "other";
export type DsaDifficulty = "easy" | "medium" | "hard";
export type DsaStatus = "attempted" | "solved" | "review";
export type PlacementCategory = "aptitude" | "technical" | "dsa" | "hr" | "resume" | "projects" | "mock" | "company" | "other";
export type ApplicationStatus = "wishlist" | "applied" | "oa" | "interview" | "offer" | "rejected" | "withdrawn";

export interface Subject {
  id: string;
  name: string;
  created_at: string;
  archived_at: string | null;
}

export interface StudyTask {
  id: string;
  subject_id: string | null;
  title: string;
  due_date: string | null;
  est_minutes: number | null;
  done_at: string | null;
  created_at: string;
}

export interface FocusSession {
  id: string;
  subject_id: string | null;
  task_id: string | null;
  planned_minutes: number;
  started_at: string;
  completed_at: string | null;
  abandoned_at: string | null;
  credited_minutes: number | null;
}

export interface DsaProblem {
  id: string;
  title: string;
  platform: DsaPlatform;
  url: string | null;
  difficulty: DsaDifficulty;
  topic: string;
  status: DsaStatus;
  day: string;
  minutes: number | null;
  notes: string | null;
}

export interface DsaSummaryRow {
  topic: string;
  difficulty: DsaDifficulty;
  status: DsaStatus;
  n: number | string;
}

export interface PlacementTask {
  id: string;
  category: PlacementCategory;
  title: string;
  due_date: string | null;
  done_at: string | null;
}

export interface JobApplication {
  id: string;
  company: string;
  role: string;
  status: ApplicationStatus;
  applied_on: string | null;
  next_step_on: string | null;
  notes: string | null;
  updated_at: string;
}

export interface SleepLog {
  id: string;
  day: string;
  slept_at: string;
  woke_at: string;
  quality: number | null;
  duration_min: number;
}

export interface WaterLog {
  id: string;
  day: string;
  ml: number;
  created_at: string;
}

export interface Routine {
  id: string;
  name: string;
  period: "morning" | "evening" | "custom";
  archived_at: string | null;
}

export interface RoutineStep {
  id: string;
  routine_id: string;
  title: string;
  position: number;
}

export interface MoodLog {
  id: string;
  day: string;
  mood: number;
  energy: number | null;
  note: string | null;
  created_at: string;
}

export interface JournalEntry {
  id: string;
  day: string;
  title: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface CareItem {
  id: string;
  category: "skincare" | "haircare" | "grooming";
  title: string;
  every_days: number;
  time_of_day: "am" | "pm" | "any";
  notes: string | null;
  archived_at: string | null;
}
