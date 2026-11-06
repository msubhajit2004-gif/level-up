"use client";

import type { HabitStatus } from "@levelup/shared";
import { useHabitToggle } from "@/lib/hooks";
import ParticleButton from "@/components/ParticleButton";

/** A streak of a week or more is highlighted so long runs stand out at a glance. */
export function StreakChip({ streak }: { streak: number }) {
  const strong = streak >= 7;
  return (
    <span className={`chip tabular shrink-0 ${strong ? "!border-amber-400/40 !bg-amber-400/10 !text-amber-200" : ""}`}>
      {streak > 0 ? `${streak}-day streak` : "no streak"}
    </span>
  );
}

/** Today's habits with a completion toggle. Shared by the dashboard and the habits page. */
export function HabitList({ habits, onArchive, columns = false }: { habits: HabitStatus[]; onArchive?: (id: string) => void; columns?: boolean }) {
  const toggle = useHabitToggle();
  return (
    <ul className={columns ? "grid gap-2 md:grid-cols-2" : "space-y-2"}>
      {habits.map(({ habit, doneToday, streak }) => (
        <li key={habit.id} className={`row min-h-12 max-sm:flex-wrap transition ${doneToday ? "!border-neon-400/25 !bg-neon-400/[0.06]" : ""}`}>
          <ParticleButton
            variant="icon"
            role="checkbox"
            aria-checked={doneToday}
            aria-label={`${doneToday ? "Undo" : "Complete"} ${habit.title}`}
            particles={!doneToday}
            pendingLabel={null}
            successLabel={null}
            errorLabel={null}
            announce={{ pending: "Saving", success: doneToday ? "Undone" : "Habit completed", error: "Could not save, try again" }}
            onClick={() => toggle.mutateAsync({ habitId: habit.id, done: doneToday })}
            className="-m-1 h-9 w-9 shrink-0 p-1"
          >
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full border text-sm transition ${
                doneToday ? "border-neon-400 bg-neon-400 text-on-neon" : "border-white/40 hover:border-neon-400"
              }`}
            >
              {doneToday && <span aria-hidden>✓</span>}
            </span>
          </ParticleButton>
          <span className={`min-w-0 flex-1 line-clamp-2 break-words text-sm ${doneToday ? "text-white/65 line-through decoration-white/30" : "font-medium"}`}>{habit.title}</span>
          <div className="flex shrink-0 items-center gap-3 max-sm:basis-full max-sm:pl-12">
            <StreakChip streak={streak} />
            {onArchive && (
              <button type="button" onClick={() => onArchive(habit.id)} className="btn-text">
                Archive
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
