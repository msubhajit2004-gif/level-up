import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Text } from "react-native";
import {
  MOOD_LABELS,
  fetchFocusMinutes,
  fetchMoodByDay,
  fetchSleep,
  fetchWaterDay,
  fetchWaterGoal,
  formatDuration,
  waterProgress,
} from "@levelup/shared";
import { useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { GlassCard, ProgressBar } from "./ui";

function Mini({ title, state, children }: { title: string; state: "loading" | "error" | "ok"; children: ReactNode }) {
  return (
    <GlassCard title={title}>
      {state === "loading" ? <Text className="text-sm text-white/40">Loading…</Text> : state === "error" ? <Text className="text-sm text-white/40">Unavailable right now.</Text> : children}
    </GlassCard>
  );
}

/** Four independent cards: a failing query only affects its own card, never the rest of the dashboard. */
export function TodayStrip({ userId }: { userId: string }) {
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
      <Mini title="Study today" state={st(study)}>
        <Text className="text-3xl font-bold text-white">{todayMin} <Text className="text-base text-white/50">min</Text></Text>
        <Text className="text-xs text-white/40">{todayMin === 0 ? "No completed focus session yet" : "Completed focus sessions"}</Text>
      </Mini>
      <Mini title="Water" state={st(water)}>
        <Text className="text-3xl font-bold text-white">{ml.toLocaleString()} <Text className="text-base text-white/50">ml</Text></Text>
        {goal.data ? (
          <>
            <ProgressBar value={waterProgress(ml, goal.data)} />
            <Text className="mt-1 text-xs text-white/40">of {goal.data.toLocaleString()} ml</Text>
          </>
        ) : (
          <Text className="text-xs text-white/40">No goal set</Text>
        )}
      </Mini>
      <Mini title="Last sleep" state={st(sleep)}>
        {last ? (
          <>
            <Text className="text-3xl font-bold text-white">{formatDuration(last.duration_min)}</Text>
            <Text className="text-xs text-white/40">{last.day}{last.quality ? ` · quality ${last.quality}/5` : ""}</Text>
          </>
        ) : (
          <Text className="text-sm text-white/40">No sleep logged yet</Text>
        )}
      </Mini>
      <Mini title="Mood today" state={st(mood)}>
        {todayMood ? (
          <>
            <Text className="text-3xl font-bold text-white">{todayMood.avg.toFixed(1)} <Text className="text-base text-white/50">/ 5</Text></Text>
            <Text className="text-xs text-white/40">{MOOD_LABELS[Math.round(todayMood.avg)]}</Text>
          </>
        ) : (
          <Text className="text-sm text-white/40">No check-in yet</Text>
        )}
      </Mini>
    </>
  );
}
