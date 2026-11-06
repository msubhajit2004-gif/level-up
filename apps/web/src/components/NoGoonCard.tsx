"use client";

import type { HabitStatus } from "@levelup/shared";
import { FxText } from "@/components/FxText";
import { Card, CardLink } from "@/components/ui";
import { useHabitToggle } from "@/lib/hooks";
import ParticleButton from "@/components/ParticleButton";

/** The permanent NO GOON challenge is an ordinary habit titled "No goon challenge"; this finds it by that title. */
export const isNoGoon = (title: string) => /\bno[\s-]*goon\b/i.test(title);

/**
 * Pins the permanent NO GOON challenge where it can always be reached: its streak, whether today is checked in, and a one-tap
 * check-in. It reads the same habit (and uses the same toggle) as the habit list, so the two can never disagree.
 */
export function NoGoonCard({ habits, manageLink = true }: { habits: HabitStatus[]; manageLink?: boolean }) {
  const toggle = useHabitToggle();
  const h = habits.find((x) => isNoGoon(x.habit.title));
  if (!h) return null;
  const { habit, doneToday, streak } = h;
  return (
    <Card title="NO GOON challenge" action={manageLink ? <CardLink href="/habits">Habits</CardLink> : undefined} className="!border-amber-400/25">
      <div className="flex items-end gap-3">
        <FxText as="p" fx="habits.noGoonCounter" label="NO GOON streak counter" className="num text-5xl font-semibold leading-none text-amber-300">{streak}</FxText>
        <p className="pb-0.5 text-sm font-medium text-white/80">day streak</p>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-white/65">
        <span className={`chip whitespace-nowrap ${doneToday ? "!border-emerald-400/40 !bg-emerald-400/10 !text-emerald-200" : ""}`}>{doneToday ? "Checked in today" : "Not checked in today"}</span>
        <span>Permanent challenge</span>
      </p>
      <ParticleButton
        variant={doneToday ? "ghost" : "primary"}
        animateWidth={false}
        particles={!doneToday}
        pendingLabel="Saving"
        successLabel={doneToday ? "Done" : "Checked in"}
        onClick={() => toggle.mutateAsync({ habitId: habit.id, done: doneToday })}
        className="mt-4 w-full"
      >
        {doneToday ? "Undo today's check-in" : "Check in for today"}
      </ParticleButton>
    </Card>
  );
}
