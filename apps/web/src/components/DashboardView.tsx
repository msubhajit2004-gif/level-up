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

  if (isLoading) return <p className="text-white/65">Loading your dashboard…</p>;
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

  return (
    <>
      {/* Headline, in the spirit of the reference: one highlighted word. */}
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="num text-xs font-medium text-white/65 sm:text-sm">
            {dateLine}
          </p>
          <FxText as="h1" fx="dashboard.headline" label="Dashboard headline" className="mt-1.5 text-[2rem] font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            Today for <span className="text-neon-400">{name}</span>
          </FxText>
        </div>
        <Link href="/settings" aria-label="Profile and settings" className="glass mt-1 flex h-12 w-12 shrink-0 items-center justify-center !rounded-full text-lg font-semibold text-neon-300 transition-colors hover:bg-[#232325]">
          {name.trim().charAt(0).toUpperCase() || "?"}
        </Link>
      </header>

      <div className="grid gap-3 lg:grid-cols-3">
        {/* Profile hero: LIFE LEVEL, XP, streak and achievements on the one bright card. */}
        <section className="glass-lime animate-fade-up p-5 sm:p-6 lg:col-span-2" aria-label="Profile and life level">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-on-neon text-2xl font-semibold text-neon-300" aria-hidden="true">
              {name.trim().charAt(0).toUpperCase() || "?"}
            </span>
            <div className="min-w-0">
              <FxText as="h2" fx="dashboard.lifeLevel" label="Life level label" className="text-xs font-semibold  text-black/60">Life level</FxText>
              <p className="flex items-baseline gap-2">
                <span className="num text-5xl font-semibold leading-none">{life.level}</span>
                <span className="num truncate text-sm font-semibold text-black/70">{life.totalXp.toLocaleString()} XP total</span>
              </p>
            </div>
          </div>
          <div className="mt-4">
            <div
              className="h-3.5 w-full overflow-hidden rounded-full bg-black/15 ring-1 ring-inset ring-black/10"
              role="progressbar"
              aria-label="Progress to next life level"
              aria-valuenow={Math.round(life.progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full rounded-full bg-on-neon transition-[width] duration-300 ease-out" style={{ width: `${Math.round(life.progress * 100)}%` }} />
            </div>
            <p className="num mt-2 text-xs font-semibold text-black/70">
              {life.xpIntoLevel.toLocaleString()} / {life.xpForNextLevel.toLocaleString()} XP to level {life.level + 1}
            </p>
            {data.totalXp === 0 && <p className="mt-2 text-xs font-medium text-black/70">No XP yet. Complete a habit or a goal to earn some.</p>}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Link href="/progress" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-on-neon px-4 text-sm font-semibold text-neon-300 transition-colors hover:bg-black">
              View progress <span aria-hidden="true">→</span>
            </Link>
            {badgeTotal > 0 && (
              <span className="num inline-flex min-h-10 items-center rounded-lg bg-black/[0.12] px-4 text-sm font-semibold ring-1 ring-inset ring-black/10">
                {unlocked}/{badgeTotal} achievements
              </span>
            )}
          </div>
        </section>

        {/* Today's progress, after the glossy bar in the reference. */}
        <Card title="Today's progress" action={<CardLink href="/habits">Habits</CardLink>}>
          <div className="flex items-end justify-between gap-3">
            <p className="num text-5xl font-semibold leading-none">
              {Math.round(habitPct * 100)}
              <span className="text-2xl font-semibold text-white/65">%</span>
            </p>
            <p className="num pb-1 text-sm text-white/70">
              {doneCount}/{data.habits.length} habits
            </p>
          </div>
          <div className="mt-4">
            <ProgressBar size="lg" value={habitPct} label="Habits completed today" />
          </div>
          <p className="mt-3 text-xs text-white/65">
            {data.habits.length === 0 ? "Add a habit to start tracking your day." : doneCount === data.habits.length ? "Every habit done. Great work today." : `${data.habits.length - doneCount} to go today.`}
          </p>
        </Card>
      </div>

      <div className="mt-3">
        <ContributionGraph userId={userId} today={data.today} />
      </div>

      <div className={`mt-3 grid gap-3 sm:grid-cols-2 ${hasNoGoon ? "lg:grid-cols-3" : ""}`}>
        <Card title="Body level" action={<CardLink href="/body-vision">Body Vision</CardLink>}>
          {body ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <p className="num text-5xl font-semibold leading-none text-sky-300">{body.level}</p>
                <p className="num text-sm text-white/70">
                  {fmtNum(Number(body.goal.start_weight_kg), 1)} → {fmtNum(Number(body.goal.target_weight_kg), 1)} kg
                </p>
              </div>
              <div className="mt-4">
                <ProgressBar tone="sky" value={body.maxLevel > 1 ? body.unlocked / (body.maxLevel - 1) : 0} label="Progress through body levels" />
                <p className="num mt-2 text-xs text-white/65">
                  {body.nextMilestoneKg != null ? `Level ${body.level + 1} at ${body.nextMilestoneKg} kg (verified weigh-in)` : "Every milestone unlocked"}
                  {nowKg != null && body.nextMilestoneKg != null && ` · now ${fmtNum(nowKg, 1)} kg`}
                </p>
              </div>
            </>
          ) : (
            <p className="text-sm text-white/65">
              No body goal yet. <Link href="/body-vision" className="link">Set one</Link>.
            </p>
          )}
        </Card>

        <NoGoonCard habits={data.habits} />

        <Card title="Today's steps" className={hasNoGoon ? "sm:col-span-2 lg:col-span-1" : ""}>
          <div className="flex items-baseline justify-between gap-2">
            <p className="num text-4xl font-semibold leading-tight">{data.todaySteps?.toLocaleString() ?? "—"}</p>
            <p className="num text-xs text-white/65">
              {data.todaySteps == null ? "Nothing logged today" : `${Math.round(prog * 100)}% of`} {stepGoal.toLocaleString()} goal
            </p>
          </div>
          <div className="mt-2">
            <ProgressBar tone="emerald" value={prog} label="Progress to daily step goal" />
          </div>
          {data.todayStepsSource === "health_connect" ? (
            <p className="mt-3 text-xs text-emerald-300">Synced from Health Connect on your phone.</p>
          ) : (
            <NumberForm label="Log steps" placeholder="Steps today" min={0} max={200000} busy={stepsMut.isPending} onSubmit={(v) => stepsMut.mutate({ n: v, day: data.today })} />
          )}
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer py-1 text-xs font-medium text-neon-300 hover:text-neon-200">Change daily step goal</summary>
            <NumberForm label="Set goal" placeholder="Daily step goal" min={1000} max={100000} busy={goalMut.isPending} onSubmit={(v) => goalMut.mutate(v)} />
          </details>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card title="Today's habits" className="lg:col-span-2" action={<CardLink href="/habits">Manage</CardLink>}>
          {data.habits.length === 0 ? (
            <p className="text-sm text-white/65">
              No habits yet. <Link href="/habits" className="link">Add your first habit</Link>.
            </p>
          ) : (
            <>
              <HabitList habits={data.habits} columns />
            </>
          )}
        </Card>

        <Card title="Goals" action={<CardLink href="/goals">Manage</CardLink>}>
          <div className="flex gap-6">
            <div>
              <p className="num text-3xl font-semibold">{data.activeGoals.length}</p>
              <p className="text-xs text-white/65">active</p>
            </div>
            <div>
              <p className="num text-3xl font-semibold">{data.completedGoalsCount}</p>
              <p className="text-xs text-white/65">completed</p>
            </div>
          </div>
          {data.activeGoals.length === 0 ? (
            <p className="mt-4 text-sm text-white/65">
              No active goals. <Link href="/goals" className="link">Set a goal</Link>.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {goalHold.merge(data.activeGoals).slice(0, 3).map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                  <span className="min-w-0 truncate text-white/85">{g.title}</span>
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
            <p className="mt-2 text-xs text-white/65">
              +{data.activeGoals.length - 3} more · <Link href="/goals" className="link">see all</Link>
            </p>
          )}
        </Card>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <TodayRings userId={userId} today={data.today} kcal={n.kcal} kcalGoal={kcalGoal} proteinG={n.protein_g} />
        </div>
        <div className="md:col-span-2">
          <PenaltyCard userId={userId} />
        </div>
        <Card title="Today's nutrition" action={<CardLink href="/nutrition">Open</CardLink>}>
          {n.entries === 0 ? (
            <p className="text-sm text-white/65">
              Nothing logged today. <Link href="/nutrition" className="link">Log a meal</Link>.
            </p>
          ) : (
            <>
              <p className="num text-3xl font-semibold leading-tight">
                {n.kcal.toLocaleString(undefined, { maximumFractionDigits: 0 })} <span className="text-base font-medium text-white/65">kcal</span>
              </p>
              {kcalGoal ? (
                <div className="mt-2">
                  <ProgressBar value={calorieProgress(n.kcal, kcalGoal)} label="Progress to daily calorie goal" />
                  <p className="num mt-1 text-xs text-white/65">of {kcalGoal.toLocaleString()} goal</p>
                </div>
              ) : null}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <MacroBar label="Protein" grams={n.protein_g} color="bg-neon-400" share={share(n.protein_g * 4)} />
                <MacroBar label="Carbs" grams={n.carbs_g} color="bg-sky-400" share={share(n.carbs_g * 4)} />
                <MacroBar label="Fat" grams={n.fat_g} color="bg-amber-400" share={share(n.fat_g * 9)} />
              </div>
            </>
          )}
        </Card>

        <Card title="Weight" action={<CardLink href="/fitness">Open</CardLink>}>
          {data.latestWeight ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <p className="num text-3xl font-semibold leading-tight">
                  {fmtNum(Number(data.latestWeight.weight_kg), 1)} <span className="text-base font-medium text-white/65">kg</span>
                </p>
                <p className="num text-right text-xs text-white/65">
                  Logged {fmtDay(data.latestWeight.day)}
                  {startKg != null && nowKg != null && (
                    <>
                      <br />
                      {fmtDelta(nowKg - startKg, "kg")} since start
                    </>
                  )}
                </p>
              </div>
              <div className="mt-3">
                <LineChart points={weightPoints} unit="kg" height={92} target={goalKg} targetLabel={goalKg != null ? `Goal ${fmtNum(goalKg, 1)}` : undefined} />
              </div>
            </>
          ) : (
            <p className="text-sm text-white/65">
              No weight logged. <Link href="/fitness" className="link">Log your weight</Link>.
            </p>
          )}
        </Card>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <TodayStrip userId={userId} />
      </div>

      {/* Weekly steps as capsule bars, like the reference's weekly chart: the fill is the share of the goal reached. */}
      <Card title="Last 7 days of steps" className="mt-3" action={<span className="num text-xs text-white/65">{weekTotal.toLocaleString()} total · goal hit {goalDays}/7 days</span>}>
        <div className="flex items-end justify-between gap-2 sm:gap-4">
          {data.weekSteps.map((d) => {
            const isToday = d.day === data.today;
            const hit = d.steps >= stepGoal;
            const pct = maxWeek ? Math.round((d.steps / maxWeek) * 100) : 0;
            return (
              <div key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${fmtDay(d.day, true)}: ${d.steps.toLocaleString()} steps`}>
                <span className={`num rounded-md px-2 py-0.5 text-xs font-semibold ${isToday ? "bg-neon-400 text-on-neon" : "text-white/70"}`}>
                  {d.steps ? `${(d.steps / 1000).toFixed(1)}k` : "–"}
                </span>
                <div className="relative h-36 w-full max-w-[3.25rem] overflow-hidden rounded-md bg-[#232325] sm:h-44">
                  <div
                    className={`absolute inset-x-0 bottom-0 rounded-md transition-[height] duration-300 ease-out ${hit ? "bg-neon-400" : "bg-white/25"}`}
                    style={{ height: `${d.steps ? Math.max(pct, 8) : 0}%` }}
                  />
                </div>
                <span className={`text-xs ${isToday ? "font-semibold text-white" : "text-white/65"}`}>{isToday ? "Today" : weekday(d.day)}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/65">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-neon-400" /> Goal reached ({stepGoal.toLocaleString()})</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-neon-400" /> Below goal</span>
        </p>
        {data.weekSteps.every((d) => d.steps === 0) && <Empty>No steps logged this week.</Empty>}
      </Card>
    </>
  );
}
