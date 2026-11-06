"use client";

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { createGoal, daysBetween, deleteGoal, validateGoalTitle, validateTargetDate } from "@levelup/shared";
import { Card, Empty, PageTitle } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import { useGoalComplete, useGoals, useRefreshAll, useSupabase, useToday, useXpRules } from "@/lib/hooks";
import { useToastStore } from "@/store/toast";
import ParticleButton from "@/components/ParticleButton";
import { useHold } from "@/lib/useHold";
import type { Goal } from "@levelup/shared";

/** "in 12 days" / "today" / "3 days overdue" for a goal's target date. */
function dueText(today: string, target: string): { text: string; late: boolean } {
  const d = daysBetween(today, target);
  if (d === 0) return { text: "due today", late: false };
  if (d > 0) return { text: `in ${d} day${d === 1 ? "" : "s"}`, late: false };
  return { text: `${-d} day${d === -1 ? "" : "s"} overdue`, late: true };
}

export function GoalsView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data: goals, isLoading, error } = useGoals(userId);
  const { data: today } = useToday(userId);
  const rules = useXpRules();
  const complete = useGoalComplete();
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [errors, setErrors] = useState<{ title?: string; target?: string }>({});

  const add = useMutation({
    mutationFn: () => createGoal(supabase, userId, title, target.trim() || null),
    onSuccess: () => {
      setTitle("");
      setTarget("");
      refresh();
      toast("success", "Goal added");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteGoal(supabase, id),
    onSuccess: () => {
      refresh();
      toast("info", "Goal deleted");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const next = { title: validateGoalTitle(title) ?? undefined, target: validateTargetDate(target) ?? undefined };
    setErrors(next);
    if (!next.title && !next.target) add.mutate();
  }

  const hold = useHold<Goal>();
  const active = (goals ?? []).filter((g) => !g.completed_at || hold.ids.has(g.id));
  const done = (goals ?? []).filter((g) => g.completed_at);
  const rule = rules.data?.find((r) => r.source === "goal");

  return (
    <>
      <PageTitle
        title="Goals"
        subtitle={rule ? `+${rule.amount} XP per goal completed, up to ${rule.daily_cap} XP per 24 hours. Completed goals keep their XP.` : undefined}
      />
      <div className="grid gap-3 lg:grid-cols-3">
        <Card title={`Active (${active.length})`} className="lg:col-span-2">
          {isLoading && <p className="text-sm text-white/65">Loading…</p>}
          {error && <p className="text-sm text-red-300">Could not load goals: {(error as Error).message}</p>}
          {goals && active.length === 0 && <Empty>No active goals.</Empty>}
          <ul className="space-y-2">
            {active.map((g) => {
              const due = g.target_date && today ? dueText(today, g.target_date) : null;
              return (
                <li key={g.id} className="row flex-wrap sm:flex-nowrap">
                  <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                    <p className="text-sm font-medium">{g.title}</p>
                    {g.target_date && (
                      <p className={`num text-xs ${due?.late ? "text-amber-300" : "text-white/65"}`}>
                        Target {fmtDay(g.target_date, true)}
                        {due ? ` · ${due.text}` : ""}
                      </p>
                    )}
                  </div>
                  <ParticleButton
                    variant="ghost"
                    className="shrink-0"
                    successLabel="Done"
                    onClick={() => {
                      hold.hold(g);
                      return complete.mutateAsync(g.id);
                    }}
                    onSuccess={() => hold.releaseSoon(g.id)}
                    onError={() => hold.release(g.id)}
                  >
                    Complete
                  </ParticleButton>
                  <button className="btn-text" disabled={remove.isPending} onClick={() => remove.mutate(g.id)}>
                    Delete
                  </button>
                </li>
              );
            })}
          </ul>
        </Card>

        <div className="space-y-3">
          <Card title="New goal">
            <form onSubmit={submit} noValidate className="space-y-3">
              <div>
                <label className="label" htmlFor="goal-title">Goal</label>
                <input id="goal-title" className="input mt-1" placeholder="e.g. Finish the DSA sheet" aria-label="Goal title" value={title} onChange={(e) => setTitle(e.target.value)} />
                {errors.title && <p className="mt-1 text-xs text-red-300">{errors.title}</p>}
              </div>
              <div>
                <label className="label" htmlFor="goal-target">Target date (optional)</label>
                <input id="goal-target" type="date" className="input mt-1" min={today} aria-label="Target date" value={target} onChange={(e) => setTarget(e.target.value)} />
                {errors.target && <p className="mt-1 text-xs text-red-300">{errors.target}</p>}
              </div>
              <button className="btn w-full" disabled={add.isPending}>
                Add goal
              </button>
              <p className="text-xs text-white/60">Up to 50 active goals.</p>
            </form>
          </Card>

          {done.length > 0 && (
            <Card title={`Completed (${done.length})`}>
              <ul className="divide-y divide-white/10">
                {done.map((g) => (
                  <li key={g.id} className="flex items-center gap-3 py-1 text-sm text-white/70">
                    <span aria-hidden className="text-emerald-300">✓</span>
                    <span className="min-w-0 flex-1 truncate line-through decoration-white/30">{g.title}</span>
                    <button className="btn-text" disabled={remove.isPending} onClick={() => remove.mutate(g.id)}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
