import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  completeGoal,
  completeHabit,
  countFoods,
  describeXpResult,
  fetchActiveBodyGoal,
  fetchBodyGoalHistory,
  fetchBodyPhotos,
  fetchBodyRules,
  fetchMilestones,
  fetchTrendPoints,
  fetchWeighInStatus,
  fetchDashboard,
  fetchGoals,
  fetchMeals,
  fetchMealPhotos,
  fetchMeasurements,
  fetchRecentSteps,
  fetchToday,
  fetchWeightLogs,
  fetchWorkouts,
  fetchXpRules,
  searchFoods,
  uncompleteHabit,
} from "@levelup/shared";
import { useToastStore } from "../store/toast";
import { supabase } from "./supabase";

export function useDashboard(userId: string) {
  return useQuery({ queryKey: ["dashboard", userId], queryFn: () => fetchDashboard(supabase, userId) });
}

export function useGoals(userId: string) {
  return useQuery({ queryKey: ["goals", userId], queryFn: () => fetchGoals(supabase, userId) });
}

export function useXpRules() {
  return useQuery({ queryKey: ["xpRules"], queryFn: () => fetchXpRules(supabase), staleTime: 10 * 60_000 });
}

/** Everything derived from habits/goals/XP shares data, so refetch it all after any change. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useHabitToggle() {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  return useMutation({
    mutationFn: async ({ habitId, done }: { habitId: string; done: boolean }) => {
      if (done) {
        await uncompleteHabit(supabase, habitId);
        return null;
      }
      return completeHabit(supabase, habitId);
    },
    onSuccess: (result) => {
      refresh();
      if (result) {
        const m = describeXpResult(result, "habit");
        toast(m.kind, m.message);
      }
    },
    onError: (e: Error) => toast("error", e.message),
  });
}

export function useGoalComplete() {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  return useMutation({
    mutationFn: (goalId: string) => completeGoal(supabase, goalId),
    onSuccess: (result) => {
      refresh();
      const m = describeXpResult(result, "goal");
      toast(m.kind, m.message);
    },
    onError: (e: Error) => toast("error", e.message),
  });
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The user's local date (their stored timezone), the same "today" the server uses. */
export function useToday(userId: string) {
  return useQuery({ queryKey: ["today", userId], queryFn: () => fetchToday(supabase, userId), staleTime: 60_000 });
}
export function useWeightLogs(userId: string, today: string | undefined) {
  return useQuery({ queryKey: ["weight", userId, today], queryFn: () => fetchWeightLogs(supabase, userId, today!), enabled: !!today });
}
export function useMeasurements(userId: string, today: string | undefined) {
  return useQuery({ queryKey: ["measurements", userId, today], queryFn: () => fetchMeasurements(supabase, userId, today!), enabled: !!today });
}
export function useWorkouts(userId: string, today: string | undefined) {
  return useQuery({ queryKey: ["workouts", userId, today], queryFn: () => fetchWorkouts(supabase, userId, today!), enabled: !!today });
}
export function useRecentSteps(userId: string, today: string | undefined) {
  return useQuery({ queryKey: ["steps30", userId, today], queryFn: () => fetchRecentSteps(supabase, userId, today!, 30), enabled: !!today });
}
export function useFoodCount() {
  return useQuery({ queryKey: ["foodCount"], queryFn: () => countFoods(supabase), staleTime: 5 * 60_000 });
}
export function useFoodSearch(term: string) {
  return useQuery({ queryKey: ["foodSearch", term], queryFn: () => searchFoods(supabase, term, 25), enabled: term.trim().length >= 2, staleTime: 5 * 60_000 });
}
export function useMeals(userId: string, day: string | undefined) {
  return useQuery({ queryKey: ["meals", userId, day], queryFn: () => fetchMeals(supabase, userId, day!), enabled: !!day });
}
export function useMealPhotos(userId: string, day: string | undefined) {
  return useQuery({ queryKey: ["mealPhotos", userId, day], queryFn: () => fetchMealPhotos(supabase, userId, day!), enabled: !!day, staleTime: 30 * 60_000 });
}

export function useBodyRules() {
  return useQuery({ queryKey: ["bodyRules"], queryFn: () => fetchBodyRules(supabase), staleTime: 10 * 60_000 });
}
export function useActiveBodyGoal(userId: string) {
  return useQuery({ queryKey: ["bodyGoal", userId], queryFn: () => fetchActiveBodyGoal(supabase, userId) });
}
export function useBodyGoalHistory(userId: string) {
  return useQuery({ queryKey: ["bodyGoalHistory", userId], queryFn: () => fetchBodyGoalHistory(supabase, userId) });
}
export function useMilestones(goalId: string | undefined) {
  return useQuery({ queryKey: ["milestones", goalId], queryFn: () => fetchMilestones(supabase, goalId!), enabled: !!goalId });
}
export function useWeighInStatus(userId: string, enabled: boolean) {
  return useQuery({ queryKey: ["weighInStatus", userId], queryFn: () => fetchWeighInStatus(supabase), enabled });
}
export function useTrendPoints(userId: string, today: string | undefined) {
  return useQuery({ queryKey: ["trendPoints", userId, today], queryFn: () => fetchTrendPoints(supabase, userId, today!, 28), enabled: !!today });
}
export function useBodyPhotos(userId: string, limit: number, pose: "front" | "side" | "back" | null) {
  return useQuery({
    queryKey: ["bodyPhotos", userId, limit, pose],
    queryFn: () => fetchBodyPhotos(supabase, userId, { limit, pose }),
    staleTime: 30 * 60_000,
  });
}

type Notice = string | { kind: "success" | "info"; message: string } | void;

/** A mutation that refreshes all data and toasts the result (or the error). */
export function useAction<V, R = void>(fn: (v: V) => Promise<R>, notice: (r: R, v: V) => Notice) {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      refresh();
      const n = notice(r, v);
      if (typeof n === "string") toast("success", n);
      else if (n) toast(n.kind, n.message);
    },
    onError: (e: Error) => toast("error", e.message),
  });
}

/** Re-renders every `ms` so countdowns stay live. */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
