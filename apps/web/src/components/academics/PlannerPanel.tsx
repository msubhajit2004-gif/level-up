"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  archiveSubject,
  bucketTasks,
  createSubject,
  createTask,
  deleteTask,
  fetchSubjects,
  fetchTasks,
  isValidISODate,
  setTaskDone,
  validateOptionalInt,
  validateRequiredText,
  type StudyTask,
} from "@levelup/shared";
import { Card } from "@/components/ui";
import { useAction, useSupabase } from "@/lib/hooks";

export function PlannerPanel({ userId, today }: { userId: string; today: string }) {
  const supabase = useSupabase();
  const subjects = useQuery({ queryKey: ["subjects", userId], queryFn: () => fetchSubjects(supabase, userId) });
  const tasks = useQuery({ queryKey: ["tasks", userId], queryFn: () => fetchTasks(supabase, userId) });

  const [subjectName, setSubjectName] = useState("");
  const [subjectErr, setSubjectErr] = useState<string | null>(null);
  const addSubject = useAction((name: string) => createSubject(supabase, userId, name), () => {
    setSubjectName("");
    return "Subject added";
  });
  const removeSubject = useAction((id: string) => archiveSubject(supabase, id), () => ({ kind: "info" as const, message: "Subject archived" }));

  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [due, setDue] = useState("");
  const [est, setEst] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const addTask = useAction(
    (v: { title: string; subject_id: string | null; due_date: string | null; est_minutes: number | null }) => createTask(supabase, userId, v),
    () => {
      setTitle("");
      setEst("");
      return "Task added";
    },
  );
  const toggle = useAction(({ id, done }: { id: string; done: boolean }) => setTaskDone(supabase, id, done), () => undefined);
  const remove = useAction((id: string) => deleteTask(supabase, id), () => ({ kind: "info" as const, message: "Task deleted" }));

  function submitTask(e: FormEvent) {
    e.preventDefault();
    const t = validateRequiredText("Title", title, 120);
    const m = validateOptionalInt("Estimate", est, 5, 600);
    const d = due && !isValidISODate(due) ? "Pick a valid date" : null;
    setErrs({ ...(t ? { title: t } : {}), ...(m.error ? { est: m.error } : {}), ...(d ? { due: d } : {}) });
    if (!t && !m.error && !d) addTask.mutate({ title, subject_id: subject || null, due_date: due || null, est_minutes: m.value });
  }

  const b = bucketTasks(tasks.data ?? [], today);
  const nameOf = (id: string | null) => (id ? subjects.data?.find((s) => s.id === id)?.name : undefined);
  const group = (label: string, list: StudyTask[], tone = "") =>
    list.length > 0 && (
      <div className="mb-4">
        <h3 className={`mb-1 text-xs font-semibold uppercase tracking-widest ${tone || "text-white/65"}`}>{label} ({list.length})</h3>
        <ul className="space-y-1">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer accent-neon-400" aria-label={`Mark ${t.title} ${t.done_at ? "not done" : "done"}`} checked={!!t.done_at} onChange={() => toggle.mutate({ id: t.id, done: !t.done_at })} />
              <span className={`min-w-0 flex-1 truncate ${t.done_at ? "text-white/60 line-through" : ""}`}>{t.title}</span>
              <span className="text-xs text-white/60">{[nameOf(t.subject_id), t.due_date, t.est_minutes ? `${t.est_minutes} min` : null].filter(Boolean).join(" · ")}</span>
              <button className="text-xs text-white/60 hover:text-red-300" onClick={() => remove.mutate(t.id)}>Delete</button>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="grid gap-4 md:grid-cols-3">
      <Card title="Subjects">
        <form
          noValidate
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const err = validateRequiredText("Name", subjectName, 60);
            setSubjectErr(err);
            if (!err) addSubject.mutate(subjectName);
          }}
        >
          <input className="input" placeholder="e.g. Operating systems" aria-label="Subject name" value={subjectName} onChange={(e) => setSubjectName(e.target.value)} />
          <button className="btn" disabled={addSubject.isPending}>Add</button>
        </form>
        {subjectErr && <p className="mt-1 text-xs text-red-300">{subjectErr}</p>}
        <ul className="mt-3 space-y-1">
          {(subjects.data ?? []).map((s) => (
            <li key={s.id} className="flex justify-between text-sm">
              <span>{s.name}</span>
              <button className="text-xs text-white/60 hover:text-red-300" onClick={() => removeSubject.mutate(s.id)}>Archive</button>
            </li>
          ))}
          {subjects.data?.length === 0 && <li className="text-sm text-white/60">No subjects yet. Up to 30.</li>}
        </ul>
      </Card>

      <Card title="New task" className="md:col-span-2">
        <form onSubmit={submitTask} noValidate className="grid gap-2 md:grid-cols-2">
          <label className="block text-xs text-white/65 md:col-span-2">
            Title
            <input className="input mt-1" value={title} onChange={(e) => setTitle(e.target.value)} />
            {errs.title && <span className="text-red-300">{errs.title}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Subject
            <select className="input mt-1" value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">None</option>
              {(subjects.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="block text-xs text-white/65">
            Due date
            <input type="date" className="input mt-1" value={due} onChange={(e) => setDue(e.target.value)} />
            {errs.due && <span className="text-red-300">{errs.due}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Estimate (minutes, optional)
            <input className="input mt-1" inputMode="numeric" value={est} onChange={(e) => setEst(e.target.value)} />
            {errs.est && <span className="text-red-300">{errs.est}</span>}
          </label>
          <button className="btn self-end" disabled={addTask.isPending}>Add task</button>
        </form>
      </Card>

      <Card title="Planner" className="md:col-span-3">
        {tasks.isLoading && <p className="text-sm text-white/65">Loading…</p>}
        {tasks.data?.length === 0 && <p className="text-sm text-white/60">No tasks yet.</p>}
        {group("Overdue", b.overdue, "text-red-300")}
        {group("Today", b.today, "text-brand-300")}
        {group("Upcoming", b.upcoming)}
        {group("No date", b.someday)}
        {group("Recently finished", b.done)}
        <p className="text-xs text-white/55">Up to 300 open tasks. Planner tasks do not earn XP; completed focus sessions do.</p>
      </Card>
    </div>
  );
}
