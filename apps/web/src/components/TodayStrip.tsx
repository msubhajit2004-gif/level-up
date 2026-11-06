"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  fetchFocusMinutes,
  fetchMoodByDay,
  fetchSleep,
  fetchWaterDay,
  fetchWaterGoal,
  formatDuration,
  waterProgress,
  MOOD_LABELS,
} from "@levelup/shared";
import { Card, CardLink, ProgressBar } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import { useSupabase, useToday } from "@/lib/hooks";

function Mini({ title, href, state, children }: { title: string; href: string; state: "loading" | "error" | "ok"; children: ReactNode }) {
  return (
    <Card title={title} action={<CardLink href={href}>Open</CardLink>}>
      {state === "loading" ? <p className="text-sm text-white/60">Loading…</p> : state === "error" ? <p className="text-sm text-white/60">Unavailable right now.</p> : children}
    </Card>
  );
}

/** Four independent cards: a failing query only affects its own card, never the rest of the dashboard. */
export function TodayStrip({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);
  const study = useQuery({ queryKey: ["focusMinutes", userId], queryFn: () => fetchFocusMinutes(supabase, 14), enabled: !!today });
  const water = useQuery({ queryKey: ["waterDay", userId, today], queryFn: () => fetchWaterDay(supabase, userId, today!), enabled: !!today });
  const goal = useQuery({ queryKey: ["waterGoal", userId], queryFn: () => fetchWaterGoal(supabase, userId) });
  const sleep = useQuery({ queryKey: ["sleep", userId], queryFn: () => fetchSleep(supabase, userId) });
  const mood = useQuery({ queryKey: ["moodByDay", userId], queryFn: () => fetchMoodByDay(supabase, 14) });

  const st = (q: { isLoading: boolean; isError: boolean }) => (q.isError ? "error" : q.isLoading ? "loading" : "ok");
  const todayMin = (study.data ?? []).find((d) => d.day === today)?.minutes ?? 0;
  const ml = (water.data ?? []).reduce((a, w) => a + w.ml, 0);
  const last = sleep.data?.[0];
  const todayMood = (mood.data ?? []).find((d) => d.day === today);

  return (
    <>
      <Mini title="Study today" href="/academics" state={st(study)}>
        <p className="num text-3xl font-semibold">{todayMin} <span className="text-base text-white/65">min</span></p>
        <p className="text-xs text-white/60">{todayMin === 0 ? "No completed focus session yet" : "Completed focus sessions"}</p>
      </Mini>
      <Mini title="Water" href="/lifestyle" state={st(water)}>
        <p className="num text-3xl font-semibold">{ml.toLocaleString()} <span className="text-base text-white/65">ml</span></p>
        {goal.data ? <div className="mt-2"><ProgressBar value={waterProgress(ml, goal.data)} /><p className="mt-1 text-xs text-white/60">of {goal.data.toLocaleString()} ml</p></div> : <p className="text-xs text-white/60">No goal set</p>}
      </Mini>
      <Mini title="Last sleep" href="/lifestyle" state={st(sleep)}>
        {last ? (
          <>
            <p className="num text-3xl font-semibold">{formatDuration(last.duration_min)}</p>
            <p className="text-xs text-white/60">{fmtDay(last.day)}{last.quality ? ` · quality ${last.quality}/5` : ""}</p>
          </>
        ) : (
          <p className="text-sm text-white/60">No sleep logged yet</p>
        )}
      </Mini>
      <Mini title="Mood today" href="/mind" state={st(mood)}>
        {todayMood ? (
          <>
            <p className="num text-3xl font-semibold">{todayMood.avg.toFixed(1)} <span className="text-base text-white/65">/ 5</span></p>
            <p className="text-xs text-white/60">{MOOD_LABELS[Math.round(todayMood.avg)]}</p>
          </>
        ) : (
          <p className="text-sm text-white/60">No check-in yet</p>
        )}
      </Mini>
    </>
  );
}
