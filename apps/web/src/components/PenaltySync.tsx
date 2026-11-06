"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { addDays, fetchGoals, fetchHabits } from "@levelup/shared";
import { useLevelMode } from "@/components/LevelMode";
import { useSupabase, useToday } from "@/lib/hooks";
import { evaluateStreaks, type PenaltyState } from "@/lib/streakService";

/**
 * Asks the Rust streak engine whether streaks or goals were missed. Reads only the user's own habits, completions and goals
 * (row-level security still applies) and never writes anything. Returns undefined while loading or when the engine is offline.
 */
export function usePenalties(userId: string) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);
  return useQuery<PenaltyState>({
    queryKey: ["penalties", userId, today],
    enabled: !!today,
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      const since = addDays(today!, -30);
      const [habits, goals, comps] = await Promise.all([
        fetchHabits(supabase, userId, false),
        fetchGoals(supabase, userId),
        supabase.from("habit_completions").select("habit_id, day").gte("day", since).limit(5000),
      ]);
      if (comps.error) throw new Error(comps.error.message);
      return evaluateStreaks({
        today: today!,
        habits: habits.map((h) => ({ id: h.id, title: h.title })),
        completions: (comps.data ?? []) as { habit_id: string; day: string }[],
        goals: goals.map((g) => ({ id: g.id, title: g.title, target_date: g.target_date, completed_at: g.completed_at })),
      });
    },
  });
}

/** Mount once inside the signed-in shell: feeds the engine's verdict into the Level Up / Level Down mode. */
export function PenaltySync({ userId }: { userId: string }) {
  const { data } = usePenalties(userId);
  const { setAuto } = useLevelMode();
  useEffect(() => {
    if (data) setAuto(data.level_down ? "down" : "up");
  }, [data, setAuto]);
  return null;
}
