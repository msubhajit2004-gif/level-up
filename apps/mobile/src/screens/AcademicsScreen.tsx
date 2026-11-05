import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import {
  APPLICATION_LABELS,
  APPLICATION_STATUSES,
  FOCUS_MIN_XP_MINUTES,
  FOCUS_PRESETS,
  PLACEMENT_CATEGORIES,
  abandonFocus,
  addPlacementTasks,
  archiveSubject,
  bucketTasks,
  completeFocus,
  createApplication,
  createDsa,
  createSubject,
  createTask,
  daysUntil,
  deleteApplication,
  deleteDsa,
  deletePlacementTask,
  deleteTask,
  fetchActiveFocus,
  fetchApplications,
  fetchDsaProblems,
  fetchDsaSummary,
  fetchFocusMinutes,
  fetchPlacementTasks,
  fetchSubjects,
  fetchTasks,
  focusCanComplete,
  focusProgress,
  focusRemainingSeconds,
  formatClock,
  isValidISODate,
  missingSuggestions,
  nextBreakMinutes,
  setApplicationStatus,
  setDsaStatus,
  setPlacementDone,
  setTaskDone,
  startFocus,
  summarizeDsa,
  validateHttpUrl,
  validateOptionalInt,
  validateRequiredInt,
  validateRequiredText,
  type ApplicationStatus,
  type DsaDifficulty,
  type DsaPlatform,
  type DsaStatus,
  type PlacementCategory,
  type StudyTask,
} from "@levelup/shared";
import { Button, CheckRow, Field, GlassCard, PageTitle, Pills, ProgressBar } from "../components/ui";
import { useAction, useNow, useToday, useXpRules } from "../lib/hooks";
import { supabase } from "../lib/supabase";

type Tab = "focus" | "planner" | "dsa" | "placement";
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const PLATFORMS: DsaPlatform[] = ["leetcode", "codeforces", "hackerrank", "geeksforgeeks", "codechef", "other"];
const TOPICS = ["arrays", "strings", "linked_list", "stack_queue", "trees", "graphs", "dp", "greedy", "backtracking", "binary_search", "heap", "math", "bit", "other"];

function Focus({ userId, today }: { userId: string; today: string }) {
  const now = useNow(1000);
  const rules = useXpRules();
  const active = useQuery({ queryKey: ["focus", userId], queryFn: () => fetchActiveFocus(supabase, userId) });
  const minutes = useQuery({ queryKey: ["focusMinutes", userId], queryFn: () => fetchFocusMinutes(supabase, 14) });
  const subjects = useQuery({ queryKey: ["subjects", userId], queryFn: () => fetchSubjects(supabase, userId) });
  const tasks = useQuery({ queryKey: ["tasks", userId], queryFn: () => fetchTasks(supabase, userId) });
  const [planned, setPlanned] = useState("25");
  const [subject, setSubject] = useState<string>("");
  const [task, setTask] = useState<string>("");
  const [err, setErr] = useState<string | undefined>();
  const [blocks, setBlocks] = useState(0);
  const [breakEnds, setBreakEnds] = useState<number | null>(null);

  const start = useAction((v: { m: number; s: string | null; t: string | null }) => startFocus(supabase, v.m, v.s, v.t), () => ({ kind: "info" as const, message: "Focus session started. The timer follows the server clock" }));
  const complete = useAction((id: string) => completeFocus(supabase, id), (r) => {
    if (!r.already_completed) {
      setBlocks(blocks + 1);
      setBreakEnds(Date.now() + nextBreakMinutes(blocks + 1) * 60_000);
    }
    if (r.xp_awarded > 0) return { kind: "success" as const, message: `Session complete. +${r.xp_awarded} XP` };
    if (r.late) return { kind: "info" as const, message: "Recorded, but it was finished too long after the timer ended to earn XP" };
    return { kind: "info" as const, message: "Session recorded. No XP (under 15 minutes, or the daily cap)" };
  });
  const abandon = useAction((id: string) => abandonFocus(supabase, id), () => ({ kind: "info" as const, message: "Session abandoned" }));

  const a = active.data;
  const remaining = a ? focusRemainingSeconds(a.started_at, a.planned_minutes, now) : 0;
  const breakLeft = breakEnds ? Math.max(0, Math.ceil((breakEnds - now.getTime()) / 1000)) : 0;
  const xp = rules.data?.find((r) => r.source === "study");
  const todayMin = (minutes.data ?? []).find((d) => d.day === today)?.minutes ?? 0;
  const maxMin = Math.max(1, ...(minutes.data ?? []).map((d) => d.minutes));

  return (
    <View>
      <GlassCard title="Focus timer">
        {a ? (
          <View>
            <Text className="text-center text-6xl font-bold text-white">{formatClock(remaining)}</Text>
            <View className="my-3"><ProgressBar value={focusProgress(a.started_at, a.planned_minutes, now)} /></View>
            <Text className="mb-3 text-center text-xs text-white/40">{a.planned_minutes} minute session. You can finish once 95% of the time has passed on the server.</Text>
            <Button label="Complete session" onPress={() => complete.mutate(a.id)} disabled={!focusCanComplete(a.started_at, a.planned_minutes, now) || complete.isPending} />
            <View className="mt-2"><Button variant="ghost" label="Abandon" onPress={() => abandon.mutate(a.id)} /></View>
          </View>
        ) : (
          <View>
            <Pills label="Length" value={Number(planned)} options={FOCUS_PRESETS.map((m) => ({ value: m as number, label: `${m} min` }))} onChange={(m) => setPlanned(String(m))} />
            <Field label="Minutes (5 to 120)" value={planned} onChangeText={setPlanned} keyboardType="number-pad" error={err} />
            <Pills label="Subject (optional)" value={subject} options={[{ value: "", label: "None" }, ...(subjects.data ?? []).map((s) => ({ value: s.id, label: s.name }))]} onChange={setSubject} />
            <Pills label="Task (optional)" value={task} options={[{ value: "", label: "None" }, ...(tasks.data ?? []).filter((t) => !t.done_at).slice(0, 12).map((t) => ({ value: t.id, label: t.title.slice(0, 24) }))]} onChange={setTask} />
            <Button label="Start focus session" disabled={start.isPending} onPress={() => {
              const m = validateRequiredInt("Minutes", planned, 5, 120);
              setErr(m.error ?? undefined);
              if (m.value != null) start.mutate({ m: m.value, s: subject || null, t: task || null });
            }} />
            {breakLeft > 0 && <Text className="mt-3 text-center text-sm text-emerald-300">Break: {formatClock(breakLeft)} (not recorded)</Text>}
          </View>
        )}
        <Text className="mt-4 text-xs text-white/30">
          {xp ? `+${xp.amount} XP per completed session of ${FOCUS_MIN_XP_MINUTES}+ minutes, up to ${xp.daily_cap} XP per 24 hours. ` : ""}
          The server times every session, so editing the clock does not help. Starting and waiting still earns XP whether or not you studied, so treat it as an honest-effort tool, not proof.
        </Text>
      </GlassCard>
      <GlassCard title="Study time">
        <Text className="text-4xl font-bold text-white">{todayMin} <Text className="text-lg text-white/50">min today</Text></Text>
        <View className="mt-3 h-20 flex-row items-end gap-1">
          {(minutes.data ?? []).map((d) => <View key={d.day} className="flex-1 rounded-t bg-brand-500/70" style={{ height: `${(d.minutes / maxMin) * 100}%`, minHeight: 3 }} />)}
        </View>
        {minutes.data?.length === 0 && <Text className="mt-2 text-sm text-white/40">No completed sessions yet.</Text>}
      </GlassCard>
    </View>
  );
}

function Planner({ userId, today }: { userId: string; today: string }) {
  const subjects = useQuery({ queryKey: ["subjects", userId], queryFn: () => fetchSubjects(supabase, userId) });
  const tasks = useQuery({ queryKey: ["tasks", userId], queryFn: () => fetchTasks(supabase, userId) });
  const [sName, setSName] = useState("");
  const [sErr, setSErr] = useState<string | undefined>();
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [due, setDue] = useState("");
  const [est, setEst] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const addSubject = useAction((n: string) => createSubject(supabase, userId, n), () => { setSName(""); return "Subject added"; });
  const dropSubject = useAction((id: string) => archiveSubject(supabase, id), () => ({ kind: "info" as const, message: "Subject archived" }));
  const addTask = useAction((v: { title: string; subject_id: string | null; due_date: string | null; est_minutes: number | null }) => createTask(supabase, userId, v), () => { setTitle(""); setEst(""); return "Task added"; });
  const toggle = useAction((v: { id: string; done: boolean }) => setTaskDone(supabase, v.id, v.done), () => undefined);
  const remove = useAction((id: string) => deleteTask(supabase, id), () => ({ kind: "info" as const, message: "Task deleted" }));
  const nameOf = (id: string | null) => (id ? subjects.data?.find((s) => s.id === id)?.name : undefined);
  const b = bucketTasks(tasks.data ?? [], today);
  const group = (name: string, list: StudyTask[]) => list.length > 0 && (
    <View className="mb-3">
      <Text className="mb-1 text-xs font-semibold uppercase tracking-widest text-white/50">{name} ({list.length})</Text>
      {list.map((t) => <CheckRow key={t.id} checked={!!t.done_at} label={t.title} hint={[nameOf(t.subject_id), t.due_date, t.est_minutes ? `${t.est_minutes} min` : null].filter(Boolean).join(" · ")} onToggle={() => toggle.mutate({ id: t.id, done: !t.done_at })} onRemove={() => remove.mutate(t.id)} />)}
    </View>
  );

  return (
    <View>
      <GlassCard title="Subjects">
        <Field label="New subject" value={sName} onChangeText={setSName} error={sErr} />
        <Button label="Add subject" onPress={() => { const e = validateRequiredText("Name", sName, 60); setSErr(e ?? undefined); if (!e) addSubject.mutate(sName); }} />
        {(subjects.data ?? []).map((s) => (
          <View key={s.id} className="mt-2 flex-row justify-between">
            <Text className="text-white">{s.name}</Text>
            <Pressable onPress={() => dropSubject.mutate(s.id)} hitSlop={8}><Text className="text-xs text-white/40">Archive</Text></Pressable>
          </View>
        ))}
      </GlassCard>
      <GlassCard title="New task">
        <Field label="Title" value={title} onChangeText={setTitle} error={errs.title} />
        <Pills label="Subject" value={subject} options={[{ value: "", label: "None" }, ...(subjects.data ?? []).map((s) => ({ value: s.id, label: s.name }))]} onChange={setSubject} />
        <Field label="Due date (YYYY-MM-DD, optional)" value={due} onChangeText={setDue} autoCapitalize="none" error={errs.due} />
        <Field label="Estimate in minutes (optional)" value={est} onChangeText={setEst} keyboardType="number-pad" error={errs.est} />
        <Button label="Add task" disabled={addTask.isPending} onPress={() => {
          const t = validateRequiredText("Title", title, 120);
          const m = validateOptionalInt("Estimate", est, 5, 600);
          const d = due && !isValidISODate(due) ? "Use YYYY-MM-DD" : null;
          setErrs({ ...(t ? { title: t } : {}), ...(m.error ? { est: m.error } : {}), ...(d ? { due: d } : {}) });
          if (!t && !m.error && !d) addTask.mutate({ title, subject_id: subject || null, due_date: due || null, est_minutes: m.value });
        }} />
      </GlassCard>
      <GlassCard title="Planner">
        {tasks.data?.length === 0 && <Text className="text-sm text-white/40">No tasks yet.</Text>}
        {group("Overdue", b.overdue)}{group("Today", b.today)}{group("Upcoming", b.upcoming)}{group("No date", b.someday)}{group("Recently finished", b.done)}
        <Text className="text-xs text-white/30">Planner tasks do not earn XP; completed focus sessions do.</Text>
      </GlassCard>
    </View>
  );
}

function Dsa({ userId, today }: { userId: string; today: string }) {
  const summary = useQuery({ queryKey: ["dsaSummary", userId], queryFn: () => fetchDsaSummary(supabase) });
  const [limit, setLimit] = useState(20);
  const [fStatus, setFStatus] = useState<DsaStatus | "">("");
  const list = useQuery({ queryKey: ["dsaList", userId, limit, fStatus], queryFn: () => fetchDsaProblems(supabase, userId, { limit, status: fStatus || null }) });
  const [f, setF] = useState({ title: "", platform: "leetcode" as DsaPlatform, url: "", difficulty: "medium" as DsaDifficulty, topic: "arrays", status: "solved" as DsaStatus, day: "", minutes: "", notes: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const add = useAction((v: Parameters<typeof createDsa>[2]) => createDsa(supabase, userId, v), () => { setF((p) => ({ ...p, title: "", url: "", minutes: "", notes: "" })); return "Problem logged"; });
  const setStatus = useAction((v: { id: string; status: DsaStatus }) => setDsaStatus(supabase, v.id, v.status), () => undefined);
  const remove = useAction((id: string) => deleteDsa(supabase, id), () => ({ kind: "info" as const, message: "Problem deleted" }));
  const totals = summarizeDsa(summary.data ?? []);

  return (
    <View>
      <GlassCard title="Progress">
        <Text className="text-4xl font-bold text-white">{totals.solved.toLocaleString()} <Text className="text-lg text-white/50">solved</Text></Text>
        <Text className="mt-1 text-xs text-white/50">Easy {totals.byDifficulty.easy} · Medium {totals.byDifficulty.medium} · Hard {totals.byDifficulty.hard} · {totals.review} to review · {totals.attempted} attempted</Text>
        {totals.solved > 0 && <Text className="mt-3 text-sm text-white/70">Least practised: {totals.topicsByCoverage.slice(0, 4).map((t) => `${label(t.topic)} (${t.solved})`).join(", ")}</Text>}
        {summary.error && <Text className="text-sm text-red-300">Could not load your summary.</Text>}
      </GlassCard>
      <GlassCard title="Log a problem">
        <Field label="Title" value={f.title} onChangeText={(t) => setF({ ...f, title: t })} error={errs.title} />
        <Pills label="Platform" value={f.platform} options={PLATFORMS.map((p) => ({ value: p, label: label(p) }))} onChange={(p) => setF({ ...f, platform: p })} />
        <Pills label="Difficulty" value={f.difficulty} options={(["easy", "medium", "hard"] as const).map((p) => ({ value: p, label: label(p) }))} onChange={(p) => setF({ ...f, difficulty: p })} />
        <Pills label="Topic" value={f.topic} options={TOPICS.map((p) => ({ value: p, label: label(p) }))} onChange={(p) => setF({ ...f, topic: p })} />
        <Pills label="Status" value={f.status} options={(["solved", "attempted", "review"] as const).map((p) => ({ value: p, label: label(p) }))} onChange={(p) => setF({ ...f, status: p })} />
        <Field label="Link (optional)" value={f.url} onChangeText={(t) => setF({ ...f, url: t })} autoCapitalize="none" error={errs.url} />
        <Field label="Minutes (optional)" value={f.minutes} onChangeText={(t) => setF({ ...f, minutes: t })} keyboardType="number-pad" error={errs.minutes} />
        <Field label="Date (YYYY-MM-DD)" value={f.day || today} onChangeText={(t) => setF({ ...f, day: t })} autoCapitalize="none" error={errs.day} />
        <Field label="Notes (optional)" value={f.notes} onChangeText={(t) => setF({ ...f, notes: t })} error={errs.notes} />
        <Button label="Log problem" disabled={add.isPending} onPress={() => {
          const day = f.day || today;
          const next: Record<string, string> = {};
          const t = validateRequiredText("Title", f.title, 120);
          const u = validateHttpUrl(f.url);
          const m = validateOptionalInt("Minutes", f.minutes, 1, 600);
          if (t) next.title = t;
          if (u) next.url = u;
          if (m.error) next.minutes = m.error;
          if (f.notes.length > 500) next.notes = "Notes must be 500 characters or fewer";
          if (!isValidISODate(day)) next.day = "Use YYYY-MM-DD";
          setErrs(next);
          if (!Object.keys(next).length) add.mutate({ title: f.title, platform: f.platform, url: f.url || null, difficulty: f.difficulty, topic: f.topic, status: f.status, day, minutes: m.value, notes: f.notes || null });
        }} />
        <Text className="mt-2 text-xs text-white/30">Self-reported, so it does not earn XP.</Text>
      </GlassCard>
      <GlassCard title="Your problems">
        <Pills label="Filter" value={fStatus} options={[{ value: "", label: "All" }, ...(["solved", "attempted", "review"] as const).map((p) => ({ value: p as DsaStatus | "", label: label(p) }))]} onChange={(v) => { setFStatus(v); setLimit(20); }} />
        {list.data?.total === 0 && <Text className="text-sm text-white/40">Nothing here yet.</Text>}
        {(list.data?.rows ?? []).map((p) => (
          <View key={p.id} className="mb-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
            <Pressable disabled={!p.url} onPress={() => p.url && Linking.openURL(p.url)}><Text className={p.url ? "text-brand-300" : "text-white"} numberOfLines={2}>{p.title}</Text></Pressable>
            <Text className="text-xs text-white/40">{label(p.topic)} · {label(p.difficulty)} · {label(p.platform)} · {p.day}</Text>
            <View className="mt-2 flex-row items-center justify-between">
              <View className="flex-row gap-2">
                {(["solved", "attempted", "review"] as const).map((s) => (
                  <Pressable key={s} onPress={() => setStatus.mutate({ id: p.id, status: s })} className={`rounded-full border px-2 py-1 ${p.status === s ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}><Text className="text-[11px] text-white">{label(s)}</Text></Pressable>
                ))}
              </View>
              <Pressable onPress={() => remove.mutate(p.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
            </View>
          </View>
        ))}
        {list.data && list.data.rows.length < list.data.total && <Button variant="ghost" label={`Load more (${list.data.rows.length} of ${list.data.total})`} onPress={() => setLimit((l) => l + 20)} />}
      </GlassCard>
    </View>
  );
}

function Placement({ userId, today }: { userId: string; today: string }) {
  const tasks = useQuery({ queryKey: ["placementTasks", userId], queryFn: () => fetchPlacementTasks(supabase, userId) });
  const apps = useQuery({ queryKey: ["applications", userId], queryFn: () => fetchApplications(supabase, userId) });
  const [category, setCategory] = useState<PlacementCategory>("technical");
  const [title, setTitle] = useState("");
  const [titleErr, setTitleErr] = useState<string | undefined>();
  const suggestions = missingSuggestions(tasks.data ?? []);
  const addTask = useAction((v: { category: PlacementCategory; title: string }) => addPlacementTasks(supabase, userId, [v]), () => { setTitle(""); return "Added"; });
  const addSuggested = useAction(() => addPlacementTasks(supabase, userId, suggestions), () => "Suggested checklist added");
  const toggle = useAction((v: { id: string; done: boolean }) => setPlacementDone(supabase, v.id, v.done), () => undefined);
  const removeTask = useAction((id: string) => deletePlacementTask(supabase, id), () => ({ kind: "info" as const, message: "Removed" }));
  const [app, setApp] = useState({ company: "", role: "", status: "wishlist" as ApplicationStatus, next_step_on: "", notes: "" });
  const [appErrs, setAppErrs] = useState<Record<string, string>>({});
  const addApp = useAction((v: Parameters<typeof createApplication>[2]) => createApplication(supabase, userId, v), () => { setApp({ company: "", role: "", status: "wishlist", next_step_on: "", notes: "" }); return "Application added"; });
  const setStatus = useAction((v: { id: string; status: ApplicationStatus }) => setApplicationStatus(supabase, v.id, v.status), () => undefined);
  const removeApp = useAction((id: string) => deleteApplication(supabase, id), () => ({ kind: "info" as const, message: "Application deleted" }));
  const all = tasks.data ?? [];
  const doneCount = all.filter((t) => t.done_at).length;

  return (
    <View>
      <GlassCard title="Preparation checklist">
        {all.length > 0 && <View className="mb-3"><ProgressBar value={doneCount / all.length} /><Text className="mt-1 text-xs text-white/40">{doneCount} of {all.length} done</Text></View>}
        {suggestions.length > 0 && <View className="mb-3"><Button variant="ghost" label={`Add the suggested checklist (${suggestions.length} items)`} disabled={addSuggested.isPending} onPress={() => addSuggested.mutate()} /></View>}
        <Pills label="Category" value={category} options={PLACEMENT_CATEGORIES.map((c) => ({ value: c, label: label(c) }))} onChange={setCategory} />
        <Field label="Add your own item" value={title} onChangeText={setTitle} error={titleErr} />
        <Button label="Add" onPress={() => { const e = validateRequiredText("Task", title, 120); setTitleErr(e ?? undefined); if (!e) addTask.mutate({ category, title: title.trim() }); }} />
        <View className="mt-3">
          {all.map((t) => <CheckRow key={t.id} checked={!!t.done_at} label={t.title} hint={label(t.category)} onToggle={() => toggle.mutate({ id: t.id, done: !t.done_at })} onRemove={() => removeTask.mutate(t.id)} />)}
          {all.length === 0 && !tasks.isLoading && <Text className="text-sm text-white/40">Nothing yet. Add the suggested checklist or write your own.</Text>}
        </View>
      </GlassCard>
      <GlassCard title="Applications">
        <Field label="Company" value={app.company} onChangeText={(t) => setApp({ ...app, company: t })} error={appErrs.company} />
        <Field label="Role" value={app.role} onChangeText={(t) => setApp({ ...app, role: t })} error={appErrs.role} />
        <Pills label="Status" value={app.status} options={APPLICATION_STATUSES.map((s) => ({ value: s, label: APPLICATION_LABELS[s] }))} onChange={(s) => setApp({ ...app, status: s })} />
        <Field label="Next step on (YYYY-MM-DD, optional)" value={app.next_step_on} onChangeText={(t) => setApp({ ...app, next_step_on: t })} autoCapitalize="none" error={appErrs.next} />
        <Field label="Notes (optional)" value={app.notes} onChangeText={(t) => setApp({ ...app, notes: t })} error={appErrs.notes} />
        <Button label="Add application" disabled={addApp.isPending} onPress={() => {
          const next: Record<string, string> = {};
          const c = validateRequiredText("Company", app.company, 80);
          const r = validateRequiredText("Role", app.role, 80);
          if (c) next.company = c;
          if (r) next.role = r;
          if (app.next_step_on && !isValidISODate(app.next_step_on)) next.next = "Use YYYY-MM-DD";
          if (app.notes.length > 500) next.notes = "Notes must be 500 characters or fewer";
          setAppErrs(next);
          if (!Object.keys(next).length) addApp.mutate({ company: app.company, role: app.role, status: app.status, next_step_on: app.next_step_on || null, notes: app.notes || null });
        }} />
        <View className="mt-4">
          {(apps.data ?? []).map((a) => {
            const d = daysUntil(a.next_step_on, today);
            return (
              <View key={a.id} className="mb-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
                <Text className="font-medium text-white">{a.company} · {a.role}</Text>
                {a.next_step_on && <Text className={`text-xs ${d != null && d < 0 ? "text-red-300" : "text-white/50"}`}>Next step {a.next_step_on}{d != null ? (d === 0 ? " (today)" : d > 0 ? ` (in ${d} days)` : ` (${-d} days ago)`) : ""}</Text>}
                {a.notes && <Text className="text-xs text-white/40">{a.notes}</Text>}
                <View className="mt-2 flex-row flex-wrap gap-1">
                  {APPLICATION_STATUSES.map((s) => (
                    <Pressable key={s} onPress={() => setStatus.mutate({ id: a.id, status: s })} className={`rounded-full border px-2 py-1 ${a.status === s ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}><Text className="text-[11px] text-white">{APPLICATION_LABELS[s]}</Text></Pressable>
                  ))}
                </View>
                <Pressable onPress={() => removeApp.mutate(a.id)} className="mt-2" hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
              </View>
            );
          })}
          {apps.data?.length === 0 && <Text className="text-sm text-white/40">No applications yet.</Text>}
        </View>
      </GlassCard>
    </View>
  );
}

export function AcademicsScreen({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);
  const [tab, setTab] = useState<Tab>("focus");
  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;
  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Academics" subtitle="Focus sessions earn XP; the planner, DSA tracker and placement tools are for your own organisation." />
      <Pills value={tab} options={[{ value: "focus", label: "Focus" }, { value: "planner", label: "Planner" }, { value: "dsa", label: "DSA" }, { value: "placement", label: "Placement" }] as { value: Tab; label: string }[]} onChange={setTab} />
      {tab === "focus" && <Focus userId={userId} today={today} />}
      {tab === "planner" && <Planner userId={userId} today={today} />}
      {tab === "dsa" && <Dsa userId={userId} today={today} />}
      {tab === "placement" && <Placement userId={userId} today={today} />}
    </ScrollView>
  );
}
