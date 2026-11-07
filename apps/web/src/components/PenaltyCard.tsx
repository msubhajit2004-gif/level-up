"use client";

import { Card, ProgressBar } from "@/components/ui";
import { useLevelMode } from "@/components/LevelMode";
import { usePenalties } from "@/components/PenaltySync";
import { fmtDay } from "@/lib/format";

/** Penalty points from missed streaks and goals, from the Rust streak engine. Nothing here changes XP, levels or logs. */
export function PenaltyCard({ userId }: { userId: string }) {
  const { data, isLoading, isError } = usePenalties(userId);
  const { mode } = useLevelMode();

  if (isError) {
    return (
      <Card title="Penalty points">
        <p className="text-sm text-ink-2">The streak engine is not running, so penalties are not tracked right now.</p>
        <p className="mt-1 text-xs text-ink-3">
          Start it with <code className="rounded bg-white/10 px-1">npm run streak</code>. Your habits, goals and XP are not affected.
        </p>
      </Card>
    );
  }
  if (isLoading || !data) {
    return (
      <Card title="Penalty points">
        <p className="text-sm text-ink-2">Checking streaks…</p>
      </Card>
    );
  }

  const status = data.level_down
    ? "Level Down is active. Keep your streaks and finish goals on time to climb back."
    : data.at_risk
      ? `Close to Level Down: ${data.level_down_at - data.penalty_points} more points and it starts.`
      : "No Level Down risk right now.";

  return (
    <Card title="Penalty points" action={<span className="text-xs text-ink-3">Last {data.window_days} days</span>}>
      <p className="num text-3xl font-medium leading-tight">
        {data.penalty_points} <span className="text-base font-medium text-ink-2">/ {data.level_down_at}</span>
      </p>
      <div className="mt-2">
        <ProgressBar value={data.penalty_points / data.level_down_at} tone={data.level_down || data.at_risk ? "amber" : "neon"} label="Penalty points toward Level Down" />
      </div>
      <p className="mt-2 text-sm text-ink-2">{status}</p>
      <p className="mt-1 text-xs text-ink-3">
        {data.gross_penalties} points from misses, {data.recovery} earned back by active days. Showing Level {mode === "down" ? "Down" : "Up"}.
      </p>
      {data.events.length > 0 && (
        <ul className="mt-3 space-y-1">
          {data.events.slice(0, 4).map((e) => (
            <li key={`${e.kind}-${e.ref_id}-${e.day}`} className="flex items-center justify-between gap-3 text-xs text-ink-2">
              <span className="min-w-0 break-words">
                {e.title} · {e.detail}
              </span>
              <span className="num shrink-0 text-ink-3">
                {fmtDay(e.day, true)} · +{e.points}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
