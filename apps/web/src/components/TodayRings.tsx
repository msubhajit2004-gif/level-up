"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { fetchWaterDay, fetchWaterGoal } from "@levelup/shared";
import { ActivityRings } from "@/components/ActivityRings";
import { Card } from "@/components/ui";
import { useSupabase } from "@/lib/hooks";

const keyFor = (userId: string) => `levelup.proteinGoal.${userId}`;

/** The protein goal has no database column, so it lives in this browser only (per account). */
function useProteinGoal(userId: string) {
  const [goal, setGoal] = useState(0);
  useEffect(() => {
    try {
      const v = Number(window.localStorage.getItem(keyFor(userId)));
      if (Number.isFinite(v) && v > 0) setGoal(v);
    } catch {
      /* storage blocked: the goal just won't persist */
    }
  }, [userId]);
  const save = (g: number) => {
    setGoal(g);
    try {
      if (g > 0) window.localStorage.setItem(keyFor(userId), String(g));
      else window.localStorage.removeItem(keyFor(userId));
    } catch {
      /* ignore */
    }
  };
  return [goal, save] as const;
}

/** Calories, protein and water for one day (`today` is the day shown) against the daily goals, as three rings. */
export function TodayRings({ userId, today, kcal, kcalGoal, proteinG, title = "Today's targets", calorieControl }: { userId: string; today: string; kcal: number; kcalGoal: number; proteinG: number; title?: string; /** Replaces the "set a goal" link under Calories (Nutrition passes its goal form). */ calorieControl?: ReactNode }) {
  const supabase = useSupabase();
  const water = useQuery({ queryKey: ["waterDay", userId, today], queryFn: () => fetchWaterDay(supabase, userId, today) });
  const waterGoal = useQuery({ queryKey: ["waterGoal", userId], queryFn: () => fetchWaterGoal(supabase, userId) });
  const [proteinGoal, saveProteinGoal] = useProteinGoal(userId);
  const [draft, setDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const ml = (water.data ?? []).reduce((a, w) => a + w.ml, 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(draft);
    if (!Number.isFinite(n) || n < 20 || n > 500) {
      setErr("Enter 20 to 500 g");
      return;
    }
    setErr(null);
    saveProteinGoal(Math.round(n));
    setDraft("");
  }

  const rings = [
    { label: "Calories", color: "rgb(var(--neon-400))", size: 190, current: kcal, target: kcalGoal, unit: "kcal" },
    { label: "Protein", color: "rgba(237,237,237,0.78)", size: 148, current: proteinG, target: proteinGoal, unit: "g" },
    { label: "Water", color: "rgba(237,237,237,0.42)", size: 106, current: ml, target: waterGoal.data ?? 0, unit: "ml" },
  ];

  const hint = (i: number) => {
    if (i === 0 && calorieControl) return calorieControl;
    if (i === 0 && !kcalGoal)
      return (
        <Link className="link text-xs" href="/nutrition">
          Set a calorie goal
        </Link>
      );
    if (i === 2 && !waterGoal.data)
      return (
        <Link className="link text-xs" href="/lifestyle">
          Set a water goal
        </Link>
      );
    if (i === 1)
      return (
        <form className="mt-1 flex items-center gap-2" noValidate onSubmit={submit}>
          <input aria-label="Daily protein goal in grams" className="input !min-h-9 !w-24 !py-1.5" inputMode="numeric" onChange={(e) => setDraft(e.target.value)} placeholder={proteinGoal ? `Goal: ${proteinGoal} g` : "Goal (g)"} value={draft} />
          <button className="btn-text !text-neon-300" type="submit">
            {proteinGoal ? "Change" : "Set goal"}
          </button>
          {err && <span className="text-xs text-red-300">{err}</span>}
        </form>
      );
    return null;
  };

  return (
    <Card title={title} action={<span className="text-xs text-ink-3">Goals for the day</span>}>
      <ActivityRings footer={hint} rings={rings} />
      <p className="mt-4 text-xs text-ink-3">Protein goal is saved in this browser only. Calories and water goals come from your account.</p>
    </Card>
  );
}
