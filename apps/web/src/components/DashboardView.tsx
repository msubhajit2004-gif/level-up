"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { calorieProgress, fetchAchievements, getLifeLevel, logTodaySteps, stepProgress, updateStepGoal } from "@levelup/shared";
import { LineChart, MacroBar } from "@/components/charts";
import { ContributionGraph } from "@/components/ContributionGraph";
import { FxText } from "@/components/FxText";
import { HabitList } from "@/components/HabitList";
import { isNoGoon, NoGoonCard } from "@/components/NoGoonCard";
import { PenaltyCard } from "@/components/PenaltyCard";
import { TodayRings } from "@/components/TodayRings";
import { TodayStrip } from "@/components/TodayStrip";
import { Card, CardLink, Empty, ProgressBar } from "@/components/ui";
import { fmtDay, fmtDelta, fmtNum } from "@/lib/format";
import { useDashboard, useGoalComplete, useRefreshAll, useSupabase, useWeightLogs } from "@/lib/hooks";
import { useToastStore } from "@/store/toast";
import ParticleButton from "@/components/ParticleButton";
import { useHold } from "@/lib/useHold";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resetToFreshAccount } from "@/demo/client";
import type { Goal } from "@levelup/shared";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Weekday name of a "YYYY-MM-DD" day, built from its parts so no timezone shift can move it. */
const weekday = (day: string, long = false) => {
  const [y, m, d] = day.split("-").map(Number);
  const name = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return long ? name : name.slice(0, 3);
};

function NumberForm({
  label,
  placeholder,
  min,
  max,
  onSubmit,
  busy,
}: {
  label: string;
  placeholder: string;
  min: number;
  max: number;
  onSubmit: (n: number) => void;
  busy: boolean;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) {
      setError(`Enter a whole number between ${min.toLocaleString()} and ${max.toLocaleString()}`);
      return;
    }
    setError(null);
    onSubmit(n);
    setValue("");
  }
  return (
    <form onSubmit={submit} className="mt-3 space-y-1">
      <div className="flex gap-2">
        <input className="input" inputMode="numeric" placeholder={placeholder} aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn shrink-0 whitespace-nowrap" disabled={busy}>
          {label}
        </button>
      </div>
      {error && <p className="text-xs text-red-300">{error}</p>}
    </form>
  );
}

export function DashboardView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data, isLoading, error } = useDashboard(userId);
  const weights = useWeightLogs(userId, data?.today);
  const completeGoal = useGoalComplete();
  const goalHold = useHold<Goal>();
  const badges = useQuery({ queryKey: ["achievements", userId], queryFn: () => fetchAchievements(supabase) });

  const stepsMut = useMutation({
    mutationFn: ({ n, day }: { n: number; day: string }) => logTodaySteps(supabase, n, day),
    onSuccess: () => {
      refresh();
      toast("success", "Today's steps saved");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const goalMut = useMutation({
    mutationFn: (n: number) => updateStepGoal(supabase, userId, n),
    onSuccess: () => {
      refresh();
      toast("success", "Step goal updated");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  if (isLoading) return <p className="text-ink-2">Loading your dashboard…</p>;
  if (error || !data) return <p className="text-red-300">Could not load dashboard: {(error as Error | null)?.message}</p>;

  const name = data.profile?.display_name ?? "Player";
  const life = getLifeLevel(data.totalXp);
  const stepGoal = data.profile?.daily_step_goal ?? 8000;
  const prog = stepProgress(data.todaySteps, stepGoal);
  const maxWeek = Math.max(stepGoal, ...data.weekSteps.map((d) => d.steps));
  const weekTotal = data.weekSteps.reduce((a, d) => a + d.steps, 0);
  const goalDays = data.weekSteps.filter((d) => d.steps >= stepGoal).length;
  const doneCount = data.habits.filter((h) => h.doneToday).length;
  const habitPct = data.habits.length ? doneCount / data.habits.length : 0;
  const hasNoGoon = data.habits.some((h) => isNoGoon(h.habit.title));
  const body = data.bodyLevel;
  const goalKg = body ? Number(body.goal.target_weight_kg) : null;
  const startKg = body ? Number(body.goal.start_weight_kg) : null;
  const nowKg = data.latestWeight ? Number(data.latestWeight.weight_kg) : null;
  const weightPoints = [...(weights.data ?? [])].reverse().slice(-30).map((w) => ({ label: w.day, value: Number(w.weight_kg) }));
  const n = data.todayNutrition;
  const kcalFromMacros = n.protein_g * 4 + n.carbs_g * 4 + n.fat_g * 9;
  const share = (kcal: number) => (kcalFromMacros > 0 ? kcal / kcalFromMacros : 0);
  const kcalGoal = data.profile?.daily_calorie_goal ?? 0;
  const dateLine = `${weekday(data.today, true)}, ${fmtDay(data.today, true)}`;
  const unlocked = (badges.data ?? []).filter((b) => b.unlocked_at).length;
  const badgeTotal = (badges.data ?? []).length;

  async function handleStartFresh() {
    if (!window.confirm("Start fresh with 0 XP? This clears all sample progress so you can start from Level 1.")) return;
    await resetToFreshAccount("You");
    window.location.reload();
  }

  return (
    <>
      {!isSupabaseConfigured && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          <span>
            {name === "Alex"
              ? "Previewing sample data (Alex, Level 9). Want to start tracking your own progress from zero?"
              : "Demo Mode (local data in this browser)."}
          </span>
          <div className="flex items-center gap-2">
            {name === "Alex" && (
              <button
                type="button"
                onClick={handleStartFresh}
                className="rounded-lg bg-neon-400 px-3 py-1 font-semibold text-black transition hover:bg-neon-300"
              >
                Start fresh (0 XP)
              </button>
            )}
            <Link href="/settings" className="underline hover:text-white">
              Settings & data
            </Link>
          </div>
        </div>
      )}
      {/* Headline, in the spirit of the reference: one highlighted word. */}
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="meta text-ink-2">
            {dateLine}
          </p>
          <FxText as="h1" fx="dashboard.headline" label="Dashboard headline" className="display mt-2 text-5xl sm:text-7xl">
            Today for <span className="text-neon-400">{name}</span>
          </FxText>
        </div>
        <Link href="/settings" aria-label="Profile and settings" className="glass-solid mt-1 flex h-10 w-10 shrink-0 items-center justify-center !rounded-lg text-sm font-medium text-ink transition-colors hover:bg-[#222526]">
          {name.trim().charAt(0).toUpperCase() || "?"}
        </Link>
      </header>

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-3">
        {/* The moment: a scoreboard strip. The level is the biggest thing on the screen; XP is a row of lit segments. */}
        <section className="animate-fade-up border-t border-white/[0.12] pb-2 pt-5 sm:pt-6 lg:col-span-2" aria-label="Profile and life level">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <FxText as="h2" fx="dashboard.lifeLevel" label="Life level label" className="text-xs font-medium text-ink-2">Life level</FxText>
              <p className="mt-2 flex items-end gap-4">
                <span className="display num text-[7rem] leading-[0.8] text-neon-400 sm:text-[9rem]">{life.level}</span>
                <span className="meta truncate pb-1 text-ink-2">{life.totalXp.toLocaleString()} XP total</span>
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-3">
              {badgeTotal > 0 && (
                <span className="meta text-ink-2">
                  {unlocked}/{badgeTotal} achievements
                </span>
              )}
              <Link href="/progress" className="btn-ghost gap-1.5">
                View progress <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
          <div className="mt-6">
            <div
              className="segments h-5 w-full overflow-hidden bg-[#2a2d2e]"
              style={{ ["--seg" as string]: "2.5%" }}
              role="progressbar"
              aria-label="Progress to next life level"
              aria-valuenow={Math.round(life.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-neon-400 transition-[width] duration-300 ease-out" style={{ width: `${Math.round(life.progress * 100)}%` }} />
            </div>
            <p className="meta mt-3 text-ink-2">
              {life.xpIntoLevel.toLocaleString()} / {life.xpForNextLevel.toLocaleString()} XP to level {life.level + 1}
            </p>
            {data.totalXp === 0 && <p className="mt-2 text-xs text-ink-2">No XP yet. Complete a habit or a goal to earn some.</p>}
          </div>
        </section>

        {/* Today's progress, after the glossy bar in the reference. */}
        <Card title="Today's progress" action={<CardLink href="/habits">Habits</CardLink>}>
          <div className="flex items-end justify-between gap-3">
            <p className="num display text-6xl">
              {Math.round(habitPct * 100)}
              <span className="display ml-1 text-4xl text-ink-2">%</span>
            </p>
            <p className="meta pb-1 text-ink-2">
              {doneCount}/{data.habits.length} habits
            </p>
          </div>
          <div className="mt-4">
            <ProgressBar size="lg" value={habitPct} label="Habits completed today" />
          </div>
          <p className="mt-3 text-xs text-ink-2">
            {data.habits.length === 0 ? "Add a habit to start tracking your day." : doneCount === data.habits.length ? "Every habit done. Great work today." : `${data.habits.length - doneCount} to go today.`}
          </p>
        </Card>
      </div>

      {/* The four things you check every day stay up top; everything else is one tap away. */}
      <div className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-3">
        <Card title="Today's habits" className="lg:col-span-2" action={<CardLink href="/habits">Manage</CardLink>}>
          {data.habits.length === 0 ? (
            <p className="text-sm text-ink-2">
              No habits yet. <Link href="/habits" className="link">Add your first habit</Link>.
            </p>
          ) : (
            <>
              <HabitList habits={data.habits} columns />
            </>
          )}
        </Card>

        <Card title="Today's steps">
          <div className="flex items-baseline justify-between gap-2">
            <p className="num display text-5xl">{data.todaySteps?.toLocaleString() ?? "—"}</p>
            <p className="meta text-ink-2">
              {data.todaySteps == null ? "Nothing logged today" : `${Math.round(prog * 100)}% of`} {stepGoal.toLocaleString()} goal
            </p>
          </div>
          <div className="mt-2">
            <ProgressBar value={prog} label="Progress to daily step goal" />
          </div>
          {data.todayStepsSource === "health_connect" ? (
            <p className="mt-3 text-xs text-ink-2">Synced from Health Connect on your phone.</p>
          ) : (
            <NumberForm label="Log steps" placeholder="Steps today" min={0} max={200000} busy={stepsMut.isPending} onSubmit={(v) => stepsMut.mutate({ n: v, day: data.today })} />
          )}
          <details className="mt-3 text-sm">
            <summary className="link cursor-pointer py-1 text-xs">Change daily step goal</summary>
            <NumberForm label="Set goal" placeholder="Daily step goal" min={1000} max={100000} busy={goalMut.isPending} onSubmit={(v) => goalMut.mutate(v)} />
          </details>
        </Card>
      </div>

      <details className="group mt-6 border-t border-white/[0.12]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2 text-sm text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          <span>More today</span>
          <span aria-hidden="true" className="text-ink-3 transition-transform group-open:rotate-180">⌄</span>
        </summary>
      <div className="mt-6">
        <ContributionGraph userId={userId} today={data.today} />
      </div>

      <div className={`mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2 ${hasNoGoon ? "lg:grid-cols-3" : ""}`}>
        <Card title="Body level" action={<CardLink href="/body-vision">Body Vision</CardLink>}>
          {body ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <p className="num display text-6xl">{body.level}</p>
                <p className="meta text-ink-2">
                  {fmtNum(Number(body.goal.start_weight_kg), 1)} → {fmtNum(Number(body.goal.target_weight_kg), 1)} kg
                </p>
              </div>
              <div className="mt-4">
                <ProgressBar value={body.maxLevel > 1 ? body.unlocked / (body.maxLevel - 1) : 0} label="Progress through body levels" />
                <p className="meta mt-3 text-ink-2">
                  {body.nextMilestoneKg != null ? `Level ${body.level + 1} at ${body.nextMilestoneKg} kg (verified weigh-in)` : "Every milestone unlocked"}
                  {nowKg != null && body.nextMilestoneKg != null && ` · now ${fmtNum(nowKg, 1)} kg`}
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-2">
              No body goal yet. <Link href="/body-vision" className="link">Set one</Link>.
            </p>
          )}
        </Card>

        <NoGoonCard habits={data.habits} />
      </div>

      <div className="mt-6 grid gap-x-8 gap-y-6 lg:grid-cols-3">
        <Card title="Goals" action={<CardLink href="/goals">Manage</CardLink>}>
          <div className="flex gap-6">
            <div>
              <p className="num display text-4xl">{data.activeGoals.length}</p>
              <p className="mt-2 text-xs text-ink-2">active</p>
            </div>
            <div>
              <p className="num display text-4xl">{data.completedGoalsCount}</p>
              <p className="mt-2 text-xs text-ink-2">completed</p>
            </div>
          </div>
          {data.activeGoals.length === 0 ? (
            <p className="mt-4 text-sm text-ink-2">
              No active goals. <Link href="/goals" className="link">Set a goal</Link>.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.08]">
              {goalHold.merge(data.activeGoals).slice(0, 3).map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                  <span className="min-w-0 truncate text-ink">{g.title}</span>
                  <ParticleButton
                    variant="ghost"
                    className="shrink-0 !min-h-9 !px-3 !py-1 text-xs"
                    successLabel="Done"
                    onClick={() => {
                      goalHold.hold(g);
                      return completeGoal.mutateAsync(g.id);
                    }}
                    onSuccess={() => goalHold.releaseSoon(g.id)}
                    onError={() => goalHold.release(g.id)}
                  >
                    Complete
                  </ParticleButton>
                </li>
              ))}
            </ul>
          )}
          {data.activeGoals.length > 3 && (
            <p className="mt-2 text-xs text-ink-2">
              +{data.activeGoals.length - 3} more · <Link href="/goals" className="link">see all</Link>
            </p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-x-8 gap-y-6 md:grid-cols-2">
        <div className="md:col-span-2">
          <TodayRings userId={userId} today={data.today} kcal={n.kcal} kcalGoal={kcalGoal} proteinG={n.protein_g} />
        </div>
        <div className="md:col-span-2">
          <PenaltyCard userId={userId} />
        </div>
        <Card title="Today's nutrition" action={<CardLink href="/nutrition">Open</CardLink>}>
          {n.entries === 0 ? (
            <p className="text-sm text-ink-2">
              Nothing logged today. <Link href="/nutrition" className="link">Log a meal</Link>.
            </p>
          ) : (
            <>
              <p className="num display text-4xl">
                {n.kcal.toLocaleString(undefined, { maximumFractionDigits: 0 })} <span className="meta ml-1 tracking-normal text-ink-2">kcal</span>
              </p>
              {kcalGoal ? (
                <div className="mt-2">
                  <ProgressBar value={calorieProgress(n.kcal, kcalGoal)} label="Progress to daily calorie goal" />
                  <p className="meta mt-2 text-ink-2">of {kcalGoal.toLocaleString()} goal</p>
                </div>
              ) : null}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <MacroBar label="Protein" grams={n.protein_g} color="bg-neon-400" share={share(n.protein_g * 4)} />
                <MacroBar label="Carbs" grams={n.carbs_g} color="bg-white/55" share={share(n.carbs_g * 4)} />
                <MacroBar label="Fat" grams={n.fat_g} color="bg-white/30" share={share(n.fat_g * 9)} />
              </div>
            </>
          )}
        </Card>

        <Card title="Weight" action={<CardLink href="/fitness">Open</CardLink>}>
          {data.latestWeight ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <p className="num display text-4xl">
                  {fmtNum(Number(data.latestWeight.weight_kg), 1)} <span className="meta ml-1 tracking-normal text-ink-2">kg</span>
                </p>
                <p className="meta text-right text-ink-2">
                  Logged {fmtDay(data.latestWeight.day)}
                  {startKg != null && nowKg != null && (
                    <>
                      <br />
                      {fmtDelta(nowKg - startKg, "kg")} since start
                    </>
                  )}
                </p>
              </div>
              <div className="mt-6">
                <LineChart points={weightPoints} unit="kg" height={92} target={goalKg} targetLabel={goalKg != null ? `Goal ${fmtNum(goalKg, 1)}` : undefined} />
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-2">
              No weight logged. <Link href="/fitness" className="link">Log your weight</Link>.
            </p>
          )}
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TodayStrip userId={userId} />
      </div>

      {/* Weekly steps as capsule bars, like the reference's weekly chart: the fill is the share of the goal reached. */}
      <Card title="Last 7 days of steps" className="mt-6" action={<span className="meta text-ink-2">{weekTotal.toLocaleString()} total · goal hit {goalDays}/7 days</span>}>
        <div className="flex items-end justify-between gap-2 sm:gap-4">
          {data.weekSteps.map((d) => {
            const isToday = d.day === data.today;
            const hit = d.steps >= stepGoal;
            const pct = maxWeek ? Math.round((d.steps / maxWeek) * 100) : 0;
            return (
              <div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${fmtDay(d.day, true)}: ${d.steps.toLocaleString()} steps`}>
                <span className={`meta ${isToday ? "text-ink" : "text-ink-2"}`}>
                  {d.steps ? `${(d.steps / 1000).toFixed(1)}k` : "–"}
                </span>
                <div className={`relative h-24 w-full max-w-10 overflow-hidden bg-[#2a2d2e] sm:h-28 ${isToday ? "outline outline-1 outline-offset-2 outline-white/70" : ""}`}>
                  <div
                    className={`absolute inset-x-0 bottom-0 transition-[height] duration-300 ease-out ${hit ? "bg-neon-400" : "bg-white/25"}`}
                    style={{ height: `${d.steps ? Math.max(pct, 8) : 0}%` }}
                  />
                </div>
                <span className={`text-xs ${isToday ? "font-medium text-ink" : "text-ink-3"}`}>{isToday ? "Today" : weekday(d.day)}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-neon-400" /> Goal reached ({stepGoal.toLocaleString()})</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-white/25" /> Below goal</span>
        </p>
        {data.weekSteps.every((d) => d.steps === 0) && <Empty>No steps logged this week.</Empty>}
      </Card>
      </details>
    </>
  );
}
