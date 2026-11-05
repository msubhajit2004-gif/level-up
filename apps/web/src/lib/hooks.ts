"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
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
  uncompleteHabit,
} from "@levelup/shared";
import { INDIAN_ID_MIN, browseIndianCategory, indianCategories, indianDetails, isIndianFood, searchIndianFoods } from "@/lib/indianFoods";
import { createClient } from "@/lib/supabase/client";
import { useToastStore } from "@/store/toast";

export function useSupabase() {
  return useMemo(() => createClient(), []);
}

export function useDashboard(userId: string) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["dashboard", userId], queryFn: () => fetchDashboard(supabase, userId) });
}

export function useGoals(userId: string) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["goals", userId], queryFn: () => fetchGoals(supabase, userId) });
}

export function useXpRules() {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["xpRules"], queryFn: () => fetchXpRules(supabase), staleTime: 10 * 60_000 });
}

/** Everything derived from habits/goals/XP shares data, so refetch it all after any change. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useHabitToggle() {
  const supabase = useSupabase();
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
  const supabase = useSupabase();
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
  const supabase = useSupabase();
  return useQuery({ queryKey: ["today", userId], queryFn: () => fetchToday(supabase, userId), staleTime: 60_000 });
}

export function useWeightLogs(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["weight", userId, today], queryFn: () => fetchWeightLogs(supabase, userId, today!), enabled: !!today });
}
export function useMeasurements(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["measurements", userId, today], queryFn: () => fetchMeasurements(supabase, userId, today!), enabled: !!today });
}
export function useWorkouts(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["workouts", userId, today], queryFn: () => fetchWorkouts(supabase, userId, today!), enabled: !!today });
}
export function useRecentSteps(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["steps30", userId, today], queryFn: () => fetchRecentSteps(supabase, userId, today!, 30), enabled: !!today });
}
export function useFoodCount() {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["foodCount"], queryFn: () => countFoods(supabase), staleTime: 5 * 60_000 });
}
/**
 * How many INDB foods the database has. A project that imported only the older food list still has rows, but logging an INDB food
 * would fail, so Nutrition warns when this is 0 (not when the whole table is empty).
 */
export function useIndianFoodCount() {
  const supabase = useSupabase();
  return useQuery({
    queryKey: ["indianFoodCount"],
    queryFn: async () => {
      const { count, error } = await supabase.from("foods").select("fdc_id", { count: "exact", head: true }).gte("fdc_id", INDIAN_ID_MIN);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    staleTime: 5 * 60_000,
  });
}
/** Food search over the bundled Indian Nutrient Databank (INDB) ONLY. A category browses the same databank. */
export function useFoodSearch(term: string, category: string | null = null) {
  return useQuery({
    queryKey: ["foodSearch", "indb", term, category],
    queryFn: () => (category ? browseIndianCategory(category, term, 50) : searchIndianFoods(term, 25)),
    enabled: category != null || term.trim().length >= 2,
    staleTime: 5 * 60_000,
  });
}
export function useIndianCategories() {
  return useQuery({ queryKey: ["indianCategories"], queryFn: indianCategories, staleTime: Infinity });
}
export function useFoodDetails(id: number | null) {
  return useQuery({ queryKey: ["foodDetails", id], queryFn: () => indianDetails(id!), enabled: id != null && isIndianFood(id), staleTime: Infinity });
}
export function useMeals(userId: string, day: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["meals", userId, day], queryFn: () => fetchMeals(supabase, userId, day!), enabled: !!day });
}
export function useMealPhotos(userId: string, day: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["mealPhotos", userId, day], queryFn: () => fetchMealPhotos(supabase, userId, day!), enabled: !!day, staleTime: 30 * 60_000 });
}

export function useBodyRules() {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["bodyRules"], queryFn: () => fetchBodyRules(supabase), staleTime: 10 * 60_000 });
}
export function useActiveBodyGoal(userId: string) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["bodyGoal", userId], queryFn: () => fetchActiveBodyGoal(supabase, userId) });
}
export function useBodyGoalHistory(userId: string) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["bodyGoalHistory", userId], queryFn: () => fetchBodyGoalHistory(supabase, userId) });
}
export function useMilestones(goalId: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["milestones", goalId], queryFn: () => fetchMilestones(supabase, goalId!), enabled: !!goalId });
}
export function useWeighInStatus(userId: string, enabled: boolean) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["weighInStatus", userId], queryFn: () => fetchWeighInStatus(supabase), enabled });
}
export function useTrendPoints(userId: string, today: string | undefined) {
  const supabase = useSupabase();
  return useQuery({ queryKey: ["trendPoints", userId, today], queryFn: () => fetchTrendPoints(supabase, userId, today!, 28), enabled: !!today });
}
export function useBodyPhotos(userId: string, limit: number, pose: "front" | "side" | "back" | null) {
  const supabase = useSupabase();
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
