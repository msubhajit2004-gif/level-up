"use client";

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { archiveHabit, createHabit, validateHabitTitle } from "@levelup/shared";
import { Ring } from "@/components/charts";
import { HabitList } from "@/components/HabitList";
import { NoGoonCard } from "@/components/NoGoonCard";
import { Card, MiniStat, PageTitle } from "@/components/ui";
import { useDashboard, useRefreshAll, useSupabase, useXpRules } from "@/lib/hooks";
import { useToastStore } from "@/store/toast";

export function HabitsView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data, isLoading, error } = useDashboard(userId);
  const rules = useXpRules();
  const [title, setTitle] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: (t: string) => createHabit(supabase, userId, t),
    onSuccess: () => {
      setTitle("");
      refresh();
      toast("success", "Habit added");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const archive = useMutation({
    mutationFn: (id: string) => archiveHabit(supabase, id),
    onSuccess: () => {
      refresh();
      toast("info", "Habit archived");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const err = validateHabitTitle(title);
    setFormError(err);
    if (!err) add.mutate(title);
  }

  const rule = rules.data?.find((r) => r.source === "habit");
  const habits = data?.habits ?? [];
  const done = habits.filter((h) => h.doneToday).length;
  const best = habits.reduce((m, h) => Math.max(m, h.streak), 0);
  const active = habits.filter((h) => h.streak > 0).length;

  return (
    <>
      <PageTitle
        title="Habits"
        subtitle={rule ? `+${rule.amount} XP per habit completed, up to ${rule.daily_cap} XP per 24 hours. Each habit counts once per day.` : undefined}
      />
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {data && habits.length > 0 && (
            <Card title="Today">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <Ring value={done / habits.length} size={96} label="Habits done today">
                  <span className="num text-2xl font-semibold">{done}/{habits.length}</span>
                </Ring>
                <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:max-w-sm">
                  <MiniStat label="Best" value={`${best} days`} hint="longest streak" />
                  <MiniStat label="Running" value={`${active} of ${habits.length}`} hint="with a streak" />
                </div>
              </div>
            </Card>
          )}
          <Card title="Your habits">
            {isLoading && <p className="text-sm text-white/65">Loading…</p>}
            {error && <p className="text-sm text-red-300">Could not load habits: {(error as Error).message}</p>}
            {data && habits.length === 0 && <p className="text-sm text-white/65">No active habits yet. Add one on the right.</p>}
            {data && habits.length > 0 && <HabitList habits={habits} onArchive={(id) => archive.mutate(id)} />}
          </Card>
        </div>

        <div className="space-y-3">
          {data && <NoGoonCard habits={habits} manageLink={false} />}
          <Card title="New habit">
            <form onSubmit={submit} noValidate className="space-y-2">
              <div className="flex gap-2">
                <input className="input" placeholder="e.g. Read 20 minutes" aria-label="Habit name" value={title} onChange={(e) => setTitle(e.target.value)} />
                <button className="btn shrink-0 whitespace-nowrap" disabled={add.isPending}>
                  Add habit
                </button>
              </div>
              {formError && <p className="text-xs text-red-300">{formError}</p>}
              <p className="text-xs text-white/60">Up to 20 active habits. Archive one to make room.</p>
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
