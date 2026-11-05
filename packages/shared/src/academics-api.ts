import type { SupabaseClient } from "@supabase/supabase-js";
import { unwrap } from "./api-utils";
import type {
  ApplicationStatus,
  DsaDifficulty,
  DsaPlatform,
  DsaProblem,
  DsaStatus,
  DsaSummaryRow,
  FocusSession,
  JobApplication,
  PlacementCategory,
  PlacementTask,
  StudyTask,
  Subject,
} from "./types";

// ---------------------------------------------------------------- subjects + planner

export async function fetchSubjects(supabase: SupabaseClient, userId: string): Promise<Subject[]> {
  return (unwrap(await supabase.from("subjects").select("*").eq("user_id", userId).is("archived_at", null).order("name").limit(30)) ?? []) as Subject[];
}
export async function createSubject(supabase: SupabaseClient, userId: string, name: string): Promise<void> {
  unwrap(await supabase.from("subjects").insert({ user_id: userId, name: name.trim() }));
}
export async function archiveSubject(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("subjects").update({ archived_at: new Date().toISOString() }).eq("id", id));
}

/** All open tasks (the database caps them at 300) plus the 30 most recently finished. */
export async function fetchTasks(supabase: SupabaseClient, userId: string): Promise<StudyTask[]> {
  const cols = "id, subject_id, title, due_date, est_minutes, done_at, created_at";
  const [open, done] = await Promise.all([
    supabase.from("study_tasks").select(cols).eq("user_id", userId).is("done_at", null).order("due_date", { nullsFirst: false }).limit(300),
    supabase.from("study_tasks").select(cols).eq("user_id", userId).not("done_at", "is", null).order("done_at", { ascending: false }).limit(30),
  ]);
  return [...((unwrap(open) ?? []) as StudyTask[]), ...((unwrap(done) ?? []) as StudyTask[])];
}
export async function createTask(
  supabase: SupabaseClient,
  userId: string,
  t: { title: string; subject_id?: string | null; due_date?: string | null; est_minutes?: number | null },
): Promise<void> {
  unwrap(await supabase.from("study_tasks").insert({ user_id: userId, title: t.title.trim(), subject_id: t.subject_id ?? null, due_date: t.due_date || null, est_minutes: t.est_minutes ?? null }));
}
export async function setTaskDone(supabase: SupabaseClient, id: string, done: boolean): Promise<void> {
  unwrap(await supabase.from("study_tasks").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id));
}
export async function deleteTask(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("study_tasks").delete().eq("id", id));
}

// ---------------------------------------------------------------- focus sessions (Pomodoro)

export async function fetchActiveFocus(supabase: SupabaseClient, userId: string): Promise<FocusSession | null> {
  return unwrap(
    await supabase.from("focus_sessions").select("*").eq("user_id", userId).is("completed_at", null).is("abandoned_at", null).maybeSingle(),
  ) as FocusSession | null;
}
export async function startFocus(supabase: SupabaseClient, plannedMinutes: number, subjectId: string | null, taskId: string | null) {
  return unwrap(await supabase.rpc("start_focus_session", { p_planned_minutes: plannedMinutes, p_subject_id: subjectId, p_task_id: taskId })) as {
    id: string;
    started_at: string;
    planned_minutes: number;
  };
}
export interface FocusResult {
  already_completed: boolean;
  xp_awarded: number;
  credited_minutes: number;
  late: boolean;
}
/** The server checks its own clock; completing early is rejected. */
export async function completeFocus(supabase: SupabaseClient, id: string): Promise<FocusResult> {
  return unwrap(await supabase.rpc("complete_focus_session", { p_id: id })) as FocusResult;
}
export async function abandonFocus(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.rpc("abandon_focus_session", { p_id: id }));
}
export async function fetchFocusMinutes(supabase: SupabaseClient, days = 14): Promise<{ day: string; minutes: number }[]> {
  const rows = (unwrap(await supabase.rpc("focus_minutes_by_day", { p_days: days })) ?? []) as { day: string; minutes: number | string }[];
  return rows.map((r) => ({ day: r.day, minutes: Number(r.minutes) }));
}

// ---------------------------------------------------------------- DSA tracker

export async function fetchDsaSummary(supabase: SupabaseClient): Promise<DsaSummaryRow[]> {
  return (unwrap(await supabase.rpc("dsa_summary")) ?? []) as DsaSummaryRow[];
}

/** One page of problems (newest first). `total` is the full count for the active filters. */
export async function fetchDsaProblems(
  supabase: SupabaseClient,
  userId: string,
  opts: { limit?: number; status?: DsaStatus | null; topic?: string | null } = {},
): Promise<{ rows: DsaProblem[]; total: number }> {
  let q = supabase
    .from("dsa_problems")
    .select("id, title, platform, url, difficulty, topic, status, day, minutes, notes", { count: "exact" })
    .eq("user_id", userId)
    .order("day", { ascending: false })
    .order("created_at", { ascending: false })
    .range(0, Math.min(Math.max(opts.limit ?? 20, 1), 200) - 1);
  if (opts.status) q = q.eq("status", opts.status);
  if (opts.topic) q = q.eq("topic", opts.topic);
  const { data, error, count } = await q;
  if (error) throw new Error(error.message);
  return { rows: (data ?? []) as DsaProblem[], total: count ?? 0 };
}
export interface DsaInput {
  title: string;
  platform: DsaPlatform;
  url?: string | null;
  difficulty: DsaDifficulty;
  topic: string;
  status: DsaStatus;
  day: string;
  minutes?: number | null;
  notes?: string | null;
}
export async function createDsa(supabase: SupabaseClient, userId: string, p: DsaInput): Promise<void> {
  unwrap(await supabase.from("dsa_problems").insert({ user_id: userId, ...p, title: p.title.trim(), url: p.url?.trim() || null, notes: p.notes?.trim() || null, minutes: p.minutes ?? null }));
}
export async function setDsaStatus(supabase: SupabaseClient, id: string, status: DsaStatus): Promise<void> {
  unwrap(await supabase.from("dsa_problems").update({ status }).eq("id", id));
}
export async function deleteDsa(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("dsa_problems").delete().eq("id", id));
}

// ---------------------------------------------------------------- placement preparation

export async function fetchPlacementTasks(supabase: SupabaseClient, userId: string): Promise<PlacementTask[]> {
  return (unwrap(await supabase.from("placement_tasks").select("id, category, title, due_date, done_at").eq("user_id", userId).order("created_at").limit(200)) ?? []) as PlacementTask[];
}
/** Adds items, silently skipping any that already exist (safe to click twice). */
export async function addPlacementTasks(supabase: SupabaseClient, userId: string, items: { category: PlacementCategory; title: string }[]): Promise<void> {
  if (items.length === 0) return;
  unwrap(
    await supabase.from("placement_tasks").upsert(items.map((i) => ({ user_id: userId, ...i })), { onConflict: "user_id,category,title", ignoreDuplicates: true }),
  );
}
export async function setPlacementDone(supabase: SupabaseClient, id: string, done: boolean): Promise<void> {
  unwrap(await supabase.from("placement_tasks").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id));
}
export async function deletePlacementTask(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("placement_tasks").delete().eq("id", id));
}

export async function fetchApplications(supabase: SupabaseClient, userId: string): Promise<JobApplication[]> {
  return (unwrap(
    await supabase.from("job_applications").select("id, company, role, status, applied_on, next_step_on, notes, updated_at").eq("user_id", userId).order("updated_at", { ascending: false }).limit(300),
  ) ?? []) as JobApplication[];
}
export async function createApplication(
  supabase: SupabaseClient,
  userId: string,
  a: { company: string; role: string; status: ApplicationStatus; applied_on?: string | null; next_step_on?: string | null; notes?: string | null },
): Promise<void> {
  unwrap(await supabase.from("job_applications").insert({ user_id: userId, company: a.company.trim(), role: a.role.trim(), status: a.status, applied_on: a.applied_on || null, next_step_on: a.next_step_on || null, notes: a.notes?.trim() || null }));
}
export async function setApplicationStatus(supabase: SupabaseClient, id: string, status: ApplicationStatus): Promise<void> {
  unwrap(await supabase.from("job_applications").update({ status }).eq("id", id));
}
export async function deleteApplication(supabase: SupabaseClient, id: string): Promise<void> {
  unwrap(await supabase.from("job_applications").delete().eq("id", id));
}
