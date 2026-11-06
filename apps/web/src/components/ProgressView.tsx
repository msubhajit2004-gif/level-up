"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  activityStreak,
  averageOf,
  claimChallenge,
  fetchAchievements,
  fetchChallenges,
  fetchDailyActivity,
  formatDuration,
  percentChange,
  unlockAndDescribeAchievements,
  weekOverWeek,
  type DayActivity,
} from "@levelup/shared";
import { Card, PageTitle, ProgressBar } from "@/components/ui";
import { BarChart } from "@/components/charts";
import { ContributionGraph } from "@/components/ContributionGraph";
import { fmtStamp } from "@/lib/format";
import { useAction, useSupabase, useToday } from "@/lib/hooks";
import { useToastStore } from "@/store/toast";


function Delta({ cur, prev, hasPrev }: { cur: number; prev: number; hasPrev: boolean }) {
  const pct = hasPrev ? percentChange(cur, prev) : null;
  if (pct == null) return <span className="text-xs text-white/55">{hasPrev ? "no baseline" : "needs 2 weeks"}</span>;
  return <span className={`text-xs ${pct >= 0 ? "text-emerald-300" : "text-amber-300"}`}>{pct >= 0 ? "+" : ""}{pct}% vs last week</span>;
}

export function ProgressView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const toast = useToastStore((s) => s.push);
  const { data: today } = useToday(userId);
  const activity = useQuery({ queryKey: ["activity", userId, today], queryFn: () => fetchDailyActivity(supabase, 90), enabled: !!today });
  const challenges = useQuery({ queryKey: ["challenges", userId], queryFn: () => fetchChallenges(supabase) });
  const badges = useQuery({ queryKey: ["achievements", userId], queryFn: () => fetchAchievements(supabase) });
  const [range, setRange] = useState<14 | 30 | 90>(30);

  // Unlock anything newly earned (the server decides) and announce it once.
  useEffect(() => {
    let cancelled = false;
    unlockAndDescribeAchievements(supabase)
      .then((titles) => {
        if (cancelled || titles.length === 0) return;
        for (const t of titles) toast("success", `Achievement unlocked: ${t}`);
        void badges.refetch();
      })
      .catch(() => undefined); // best effort: the badge grid below shows any real error
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  const claim = useAction((key: string) => claimChallenge(supabase, key), (r) =>
    r.xp_awarded > 0 ? `Challenge claimed. +${r.xp_awarded} XP` : { kind: "info" as const, message: r.already_claimed ? "Already claimed this week" : "Claimed. No XP (daily challenge cap reached)" });

  if (!today) return <p className="text-white/65">Loading…</p>;
  const days: DayActivity[] = activity.data ?? [];
  const streak = activityStreak(days, today);
  const w = weekOverWeek(days);
  const slice = days.slice(-range);
  const unlocked = (badges.data ?? []).filter((b) => b.unlocked_at).length;
  const sleepAvg = averageOf(slice.map((d) => d.sleep_min));

  const series = (pick: (d: DayActivity) => number | null) => slice.map((d) => ({ label: d.day, value: pick(d) ?? 0 }));

  return (
    <>
      <PageTitle title="Progress" subtitle="Activity, weekly challenges and achievements." />

      <div className="grid gap-3 md:grid-cols-3">
        <Card title="Activity streak">
          {activity.isLoading ? <p className="text-sm text-white/60">Loading…</p> : activity.error ? <p className="text-sm text-red-300">Could not load activity.</p> : (
            <>
              <p className="num text-5xl font-semibold leading-none text-neon-300">{streak}</p>
              <p className="mt-2 text-xs text-white/65">{streak === 1 ? "day" : "days"} in a row with something logged{days.length > 0 && streak >= days.length ? ` (the last ${days.length} days)` : ""}</p>
            </>
          )}
        </Card>
        <Card title="Last 7 days" className="md:col-span-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {([
              ["XP", w.current.xp, w.previous.xp],
              ["Habits", w.current.habits_done, w.previous.habits_done],
              ["Workouts", w.current.workouts, w.previous.workouts],
              ["Focus min", w.current.focus_minutes, w.previous.focus_minutes],
            ] as const).map(([label, cur, prev]) => (
              <div key={label}>
                <p className="num text-3xl font-semibold leading-tight">{cur.toLocaleString()}</p>
                <p className="text-xs font-medium text-white/75">{label}</p>
                <Delta cur={cur} prev={prev} hasPrev={w.hasPrevious} />
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-white/65">{w.current.active_days} of the last 7 days had something logged. The weekly challenges below count Monday to Sunday instead, so their numbers can differ.</p>
        </Card>

        <Card title="Weekly challenges" className="md:col-span-3">
          <p className="mb-3 text-xs text-white/60">
            Progress counts only activity that already earned XP, so it follows the same daily limits. Each challenge pays 30 XP once a week (at most 90 XP a week in total).
            Weeks run Monday to Sunday in your timezone.
          </p>
          {challenges.error && <p className="text-sm text-red-300">Could not load challenges.</p>}
          <div className="grid gap-3 md:grid-cols-3">
            {(challenges.data ?? []).map((c) => {
              const done = c.progress >= c.target;
              const ready = done && !c.claimed;
              return (
                <div key={c.key} className={`flex flex-col rounded-xl border p-4 ${ready ? "border-emerald-400/50 bg-emerald-400/[0.07]" : c.claimed ? "border-white/10 bg-black/10 opacity-80" : "border-white/10 bg-black/20"}`}>
                  <h3 className="text-sm font-semibold">{c.title}</h3>
                  <p className="mb-3 text-xs text-white/70">{c.description}</p>
                  <div className="mt-auto">
                  <p className="num mb-1.5 flex items-baseline justify-between text-xs text-white/70"><span><strong className="text-lg font-semibold text-white">{Math.min(c.progress, c.target)}</strong> / {c.target}</span><span className="chip">+{c.xp} XP</span></p>
                  <ProgressBar tone={done ? "emerald" : "brand"} value={Math.min(1, c.progress / c.target)} label={`${c.title} progress`} />
                  <button className="btn mt-3 w-full" disabled={!done || c.claimed || claim.isPending} onClick={() => claim.mutate(c.key)}>
                    {c.claimed ? "Claimed" : done ? `Claim ${c.xp} XP` : "In progress"}
                  </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="min-w-0 md:col-span-3">
          <ContributionGraph userId={userId} today={today} />
        </div>

        <Card title="Trends" className="md:col-span-3">
          <div className="mb-3 flex gap-2" role="group" aria-label="Range">
            {([14, 30, 90] as const).map((r) => (
              <button key={r} onClick={() => setRange(r)} aria-pressed={range === r} className={`min-h-10 rounded-lg border px-4 text-xs font-medium transition ${range === r ? "border-neon-400/60 bg-neon-400/10 text-neon-200" : "border-white/20 text-white/75 hover:bg-white/10"}`}>{r} days</button>
            ))}
          </div>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-6">
            {/* One lead chart (XP, the number the whole app is about) in the accent; every other series is a quiet neutral. */}
            <div className="md:col-span-2 lg:col-span-6">
              <BarChart title="XP earned" unit="XP" points={series((d) => d.xp)} color="bg-neon-400" height={144} />
            </div>
            <div className="lg:col-span-2"><BarChart title="Focus minutes" unit="min" points={series((d) => d.focus_minutes)} color="bg-white/35" /></div>
            <div className="lg:col-span-2"><BarChart title="Water" unit="ml" points={series((d) => d.water_ml)} color="bg-white/35" /></div>
            <div className="lg:col-span-2"><BarChart title={`Sleep${sleepAvg ? ` (avg ${formatDuration(Math.round(sleepAvg))})` : ""}`} unit="min" points={series((d) => d.sleep_min)} color="bg-white/35" /></div>
            <div className="lg:col-span-3"><BarChart title="Calories logged" unit="kcal" points={series((d) => d.meals_kcal)} color="bg-white/35" /></div>
            <div className="lg:col-span-3"><BarChart title="Steps" unit="steps" points={series((d) => d.steps)} color="bg-white/35" /></div>
          </div>
        </Card>

        <Card title={`Achievements (${unlocked} of ${(badges.data ?? []).length})`} className="md:col-span-3">
          {badges.error && <p className="text-sm text-red-300">Could not load achievements.</p>}
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {[...(badges.data ?? [])].sort((a, b) => (a.unlocked_at && b.unlocked_at ? b.unlocked_at.localeCompare(a.unlocked_at) : a.unlocked_at ? -1 : b.unlocked_at ? 1 : b.value / b.threshold - a.value / a.threshold)).map((b) => (
              <li key={b.key} className={`rounded-xl border p-3 ${b.unlocked_at ? "border-neon-400/50 bg-neon-600/10" : "border-white/10 bg-black/20"}`}>
                <p className="flex items-center justify-between text-sm font-semibold">
                  <span className={b.unlocked_at ? "" : "text-white/70"}>{b.title}</span>
                  <span aria-label={b.unlocked_at ? undefined : "Locked"} className={`text-[11px] font-normal ${b.unlocked_at ? "text-neon-300" : "text-white/60"}`}>{b.unlocked_at ? "Unlocked" : "Locked"}</span>
                </p>
                <p className="text-xs text-white/65">{b.description}</p>
                {b.unlocked_at ? (
                  <p className="mt-1 text-[11px] text-white/60">{fmtStamp(b.unlocked_at)}</p>
                ) : (
                  <div className="mt-2"><ProgressBar value={Math.min(1, b.value / b.threshold)} /><p className="mt-1 text-[11px] text-white/60">{Math.min(b.value, b.threshold).toLocaleString()} / {b.threshold.toLocaleString()}</p></div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
