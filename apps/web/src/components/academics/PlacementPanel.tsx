"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  APPLICATION_LABELS,
  APPLICATION_STATUSES,
  PLACEMENT_CATEGORIES,
  addPlacementTasks,
  createApplication,
  daysUntil,
  deleteApplication,
  deletePlacementTask,
  fetchApplications,
  fetchPlacementTasks,
  isValidISODate,
  missingSuggestions,
  setApplicationStatus,
  setPlacementDone,
  validateRequiredText,
  type ApplicationStatus,
  type PlacementCategory,
} from "@levelup/shared";
import { Card, ProgressBar } from "@/components/ui";
import { useAction, useSupabase } from "@/lib/hooks";

const label = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export function PlacementPanel({ userId, today }: { userId: string; today: string }) {
  const supabase = useSupabase();
  const tasks = useQuery({ queryKey: ["placementTasks", userId], queryFn: () => fetchPlacementTasks(supabase, userId) });
  const apps = useQuery({ queryKey: ["applications", userId], queryFn: () => fetchApplications(supabase, userId) });

  const [category, setCategory] = useState<PlacementCategory>("technical");
  const [title, setTitle] = useState("");
  const [titleErr, setTitleErr] = useState<string | null>(null);
  const addTask = useAction(
    (v: { category: PlacementCategory; title: string }) => addPlacementTasks(supabase, userId, [v]),
    () => {
      setTitle("");
      return "Added";
    },
  );
  const suggestions = missingSuggestions(tasks.data ?? []);
  const addSuggested = useAction(() => addPlacementTasks(supabase, userId, suggestions), () => "Suggested checklist added");
  const toggle = useAction(({ id, done }: { id: string; done: boolean }) => setPlacementDone(supabase, id, done), () => undefined);
  const removeTask = useAction((id: string) => deletePlacementTask(supabase, id), () => ({ kind: "info" as const, message: "Removed" }));

  const [app, setApp] = useState({ company: "", role: "", status: "wishlist" as ApplicationStatus, applied_on: "", next_step_on: "", notes: "" });
  const [appErrs, setAppErrs] = useState<Record<string, string>>({});
  const addApp = useAction((v: Parameters<typeof createApplication>[2]) => createApplication(supabase, userId, v), () => {
    setApp({ company: "", role: "", status: "wishlist", applied_on: "", next_step_on: "", notes: "" });
    return "Application added";
  });
  const setStatus = useAction(({ id, status }: { id: string; status: ApplicationStatus }) => setApplicationStatus(supabase, id, status), () => undefined);
  const removeApp = useAction((id: string) => deleteApplication(supabase, id), () => ({ kind: "info" as const, message: "Application deleted" }));

  function submitApp(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    const c = validateRequiredText("Company", app.company, 80);
    const r = validateRequiredText("Role", app.role, 80);
    if (c) next.company = c;
    if (r) next.role = r;
    for (const k of ["applied_on", "next_step_on"] as const) if (app[k] && !isValidISODate(app[k])) next[k] = "Pick a valid date";
    if (app.notes.length > 500) next.notes = "Notes must be 500 characters or fewer";
    setAppErrs(next);
    if (Object.keys(next).length === 0) addApp.mutate({ company: app.company, role: app.role, status: app.status, applied_on: app.applied_on || null, next_step_on: app.next_step_on || null, notes: app.notes || null });
  }

  const all = tasks.data ?? [];
  const doneCount = all.filter((t) => t.done_at).length;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Preparation checklist">
        {all.length > 0 && (
          <div className="mb-3">
            <ProgressBar value={doneCount / all.length} />
            <p className="mt-1 text-xs text-white/60">{doneCount} of {all.length} done</p>
          </div>
        )}
        {suggestions.length > 0 && (
          <button className="btn-ghost mb-3" disabled={addSuggested.isPending} onClick={() => addSuggested.mutate()}>
            Add the suggested checklist ({suggestions.length} items you do not have yet)
          </button>
        )}
        <form
          noValidate
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const err = validateRequiredText("Task", title, 120);
            setTitleErr(err);
            if (!err) addTask.mutate({ category, title: title.trim() });
          }}
        >
          <select className="input !w-auto" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value as PlacementCategory)}>
            {PLACEMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
          <input className="input" placeholder="Add your own item" aria-label="Checklist item" value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="btn" disabled={addTask.isPending}>Add</button>
        </form>
        {titleErr && <p className="mb-2 text-xs text-red-300">{titleErr}</p>}
        {PLACEMENT_CATEGORIES.map((c) => {
          const list = all.filter((t) => t.category === c);
          if (list.length === 0) return null;
          return (
            <div key={c} className="mb-3">
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-white/65">{label(c)}</h3>
              <ul className="space-y-1">
                {list.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 text-sm">
                    <input type="checkbox" className="h-5 w-5 shrink-0 cursor-pointer accent-neon-400" aria-label={`Mark ${t.title} ${t.done_at ? "not done" : "done"}`} checked={!!t.done_at} onChange={() => toggle.mutate({ id: t.id, done: !t.done_at })} />
                    <span className={`flex-1 ${t.done_at ? "text-white/60 line-through" : ""}`}>{t.title}</span>
                    <button className="text-xs text-white/60 hover:text-red-300" onClick={() => removeTask.mutate(t.id)}>Remove</button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {all.length === 0 && !tasks.isLoading && <p className="text-sm text-white/60">Nothing yet. Add the suggested checklist or write your own.</p>}
      </Card>

      <Card title="Applications">
        <form onSubmit={submitApp} noValidate className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-white/65">
            Company
            <input className="input mt-1" value={app.company} onChange={(e) => setApp({ ...app, company: e.target.value })} />
            {appErrs.company && <span className="text-red-300">{appErrs.company}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Role
            <input className="input mt-1" value={app.role} onChange={(e) => setApp({ ...app, role: e.target.value })} />
            {appErrs.role && <span className="text-red-300">{appErrs.role}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Status
            <select className="input mt-1" value={app.status} onChange={(e) => setApp({ ...app, status: e.target.value as ApplicationStatus })}>
              {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_LABELS[s]}</option>)}
            </select>
          </label>
          <label className="block text-xs text-white/65">
            Next step on
            <input type="date" className="input mt-1" value={app.next_step_on} onChange={(e) => setApp({ ...app, next_step_on: e.target.value })} />
          </label>
          <label className="col-span-2 block text-xs text-white/65">
            Notes (optional)
            <input className="input mt-1" value={app.notes} onChange={(e) => setApp({ ...app, notes: e.target.value })} />
            {appErrs.notes && <span className="text-red-300">{appErrs.notes}</span>}
          </label>
          <button className="btn col-span-2" disabled={addApp.isPending}>Add application</button>
        </form>
        <ul className="mt-4 space-y-2">
          {(apps.data ?? []).map((a) => {
            const d = daysUntil(a.next_step_on, today);
            return (
              <li key={a.id} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{a.company} · {a.role}</span>
                  <select className="input !w-auto !py-1 text-xs" aria-label={`Status of ${a.company}`} value={a.status} onChange={(e) => setStatus.mutate({ id: a.id, status: e.target.value as ApplicationStatus })}>
                    {APPLICATION_STATUSES.map((s) => <option key={s} value={s}>{APPLICATION_LABELS[s]}</option>)}
                  </select>
                  <button className="text-xs text-white/60 hover:text-red-300" onClick={() => removeApp.mutate(a.id)}>Delete</button>
                </div>
                {a.next_step_on && (
                  <p className={`text-xs ${d != null && d < 0 ? "text-red-300" : "text-white/65"}`}>
                    Next step {a.next_step_on}{d != null ? (d === 0 ? " (today)" : d > 0 ? ` (in ${d} days)` : ` (${-d} days ago)`) : ""}
                  </p>
                )}
                {a.notes && <p className="text-xs text-white/60">{a.notes}</p>}
              </li>
            );
          })}
          {apps.data?.length === 0 && <li className="text-sm text-white/60">No applications yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
