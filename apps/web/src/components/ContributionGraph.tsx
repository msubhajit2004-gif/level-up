"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { addDays, formatDuration } from "@levelup/shared";
import { Card } from "@/components/ui";
import { contribCount, contribLevel, useContributions, useFirstYear, type ContribDay } from "@/lib/activity";
import { fmtDay, fmtNum } from "@/lib/format";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const weekdayOf = (iso: string) => WEEKDAYS[(new Date(iso + "T00:00:00Z").getUTCDay() + 6) % 7];
const plural = (n: number, one: string, many = one + "s") => `${fmtNum(n)} ${n === 1 ? one : many}`;

function Tile({ label, value, sub, accent = false }: { label: string; value: ReactNode; sub?: string; accent?: boolean }) {
  return (
    <div className={`min-w-0 rounded-xl border px-3 py-2.5 ${accent ? "border-neon-400/30 bg-neon-400/[0.07]" : "border-white/10 bg-black/20"}`}>
      <p className="truncate text-[11px] font-medium uppercase tracking-wider text-white/65">{label}</p>
      <p className={`num mt-0.5 text-2xl font-bold leading-tight ${accent ? "text-neon-300" : ""}`}>{value}</p>
      {sub && <p className="truncate text-[11px] text-white/60">{sub}</p>}
    </div>
  );
}

/** What was recorded on one day, as short labelled facts. Only areas that have data are listed. */
function dayFacts(d: ContribDay | undefined): string[] {
  if (!d) return [];
  const out: string[] = [];
  if (d.habits > 0) out.push(`${plural(d.habits, "habit")} completed`);
  if (d.workouts > 0) out.push(plural(d.workouts, "workout"));
  if (d.focus_minutes > 0) out.push(`${fmtNum(d.focus_minutes)} min focused`);
  if (d.meals_kcal > 0) out.push(`${fmtNum(d.meals_kcal)} kcal logged`);
  if (d.water_ml > 0) out.push(`${fmtNum(d.water_ml)} ml water`);
  if (d.sleep_min > 0) out.push(`${formatDuration(d.sleep_min)} sleep`);
  if (d.mood != null) out.push(`mood ${d.mood.toFixed(1)}/5`);
  return out;
}

/**
 * A GitHub-style contribution graph of the user's recorded activity: 52 weeks by 7 days, five intensity levels, per-day details on
 * hover / tap / arrow keys, summary statistics and year navigation. Used on the Dashboard and the Progress page.
 */
export function ContributionGraph({ userId, today }: { userId: string; today: string }) {
  const currentYear = Number(today.slice(0, 4));
  const firstYear = Math.min(useFirstYear(userId, today).data ?? currentYear, currentYear);
  const [year, setYear] = useState(currentYear);
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const { grid, byDay, summary, isLoading, error } = useContributions(userId, today, year);
  const scroller = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // On a phone the grid is wider than the screen; start at the most recent weeks (the right edge).
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [year, isLoading]);
  useEffect(() => setSelected(null), [year]);

  if (!grid || !summary) return null;
  const last = grid.rolling ? today : grid.to;
  const cols = grid.weeks.length;
  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const periodDays = grid.rolling ? 365 : isLeap(year) ? 366 : 365;
  const focusDay = selected ?? last; // the one cell in the tab order (roving tabindex)
  const shown = hover ?? selected;
  const shownDay = shown ? byDay.get(shown) : undefined;

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step = ({ ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key];
    if (step == null) return;
    const next = addDays(focusDay, step);
    if (next < grid!.from || next > last) return;
    e.preventDefault();
    setSelected(next);
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus());
  }

  return (
    <Card
      title="Contribution graph"
      action={
        <div className="flex items-center gap-1" role="group" aria-label="Year">
          <button type="button" className="btn-ghost !min-h-9 !px-3" aria-label="Previous year" disabled={year <= firstYear} onClick={() => setYear((y) => y - 1)}>‹</button>
          <span className="num min-w-12 text-center text-sm font-semibold" aria-live="polite">{year}</span>
          <button type="button" className="btn-ghost !min-h-9 !px-3" aria-label="Next year" disabled={year >= currentYear} onClick={() => setYear((y) => y + 1)}>›</button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile label="Contributions" value={fmtNum(summary.total)} sub={grid.rolling ? "in the last year" : `in ${year}`} />
        <Tile label="Active days" value={fmtNum(summary.activeDays)} sub={`of ${periodDays} days`} />
        <Tile accent label="Current streak" value={plural(summary.currentStreak, "day")} sub={grid.rolling ? "ending today" : "at year end"} />
        <Tile label="Longest streak" value={plural(summary.longestStreak, "day")} sub={grid.rolling ? "in the last year" : `in ${year}`} />
      </div>

      <div ref={scroller} className="-mx-1 mt-4 overflow-x-auto px-1 pb-2">
        <div className="min-w-[680px] pl-8">
          <div className="relative mb-1 h-4" aria-hidden="true">
            {grid.months.map((m) => (
              <span key={m.col} className="absolute text-[10px] font-medium text-white/65" style={{ left: `${(m.col / cols) * 100}%` }}>{m.label}</span>
            ))}
          </div>
          <div className="relative">
            {[0, 2, 4].map((r) => (
              <span key={r} className="absolute -left-8 -translate-y-1/2 text-[10px] text-white/60" style={{ top: `${((r + 0.5) / 7) * 100}%` }} aria-hidden="true">
                {["Mon", "", "Wed", "", "Fri"][r]}
              </span>
            ))}
            <div
              ref={gridRef}
              role="group"
              aria-label={`Activity by day, ${grid.rolling ? "last 52 weeks" : String(year)}. Use the arrow keys to move between days.`}
              onKeyDown={onKey}
              className="grid gap-[3px]"
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            >
              {grid.weeks.map((week) => (
                <div key={week[0].day} className="grid grid-rows-7 gap-[3px]">
                  {week.map((cell) => {
                    if (!cell.inRange) return <span key={cell.day} aria-hidden="true" className="aspect-square" />;
                    const d = byDay.get(cell.day);
                    const n = contribCount(d);
                    const isSel = selected === cell.day;
                    return (
                      <button
                        key={cell.day}
                        type="button"
                        data-day={cell.day}
                        data-level={contribLevel(n)}
                        tabIndex={cell.day === focusDay ? 0 : -1}
                        aria-pressed={isSel}
                        aria-label={`${weekdayOf(cell.day)}, ${fmtDay(cell.day, true)}: ${n === 0 ? "no activity" : plural(n, "contribution")}`}
                        title={`${fmtDay(cell.day, true)}: ${n === 0 ? "no activity" : plural(n, "contribution")}`}
                        onMouseEnter={() => setHover(cell.day)}
                        onMouseLeave={() => setHover(null)}
                        onFocus={() => setHover(cell.day)}
                        onBlur={() => setHover(null)}
                        onClick={() => setSelected(isSel ? null : cell.day)}
                        className={`cg-${contribLevel(n)} aspect-square w-full rounded-[3px] transition-[transform,box-shadow] hover:scale-125 hover:ring-2 hover:ring-white/70 ${
                          isSel ? "ring-2 ring-white" : cell.day === today ? "outline outline-1 outline-offset-1 outline-neon-400/80" : ""
                        } ${isLoading ? "animate-pulse" : ""}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-h-[3.25rem] min-w-0 flex-1 basis-full rounded-xl sm:basis-0 border border-white/10 bg-black/20 px-3 py-2 text-sm" aria-live="polite">
          {error ? (
            <span className="text-red-300">Could not load your activity.</span>
          ) : shown ? (
            <>
              <p className="num font-semibold">
                {weekdayOf(shown)}, {fmtDay(shown, true)}
                <span className="ml-2 font-normal text-white/70">
                  {contribCount(shownDay) === 0 ? "No activity recorded" : plural(contribCount(shownDay), "contribution")}
                </span>
              </p>
              {dayFacts(shownDay).length > 0 && <p className="num mt-0.5 text-xs text-white/70">{dayFacts(shownDay).join(" · ")}</p>}
            </>
          ) : (
            <span className="text-white/65">{isLoading ? "Loading your activity…" : "Hover, tap or use the arrow keys to see what you did on any day."}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-white/65" aria-hidden="true">
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`cg-${l} h-3 w-3 rounded-[3px]`} />
          ))}
          More
        </div>
      </div>
      <p className="mt-2 text-[11px] text-white/60">One contribution for each tracked area you logged in a day: habits, workouts, focus, meals, water, sleep or mood. Only what you actually recorded is counted.</p>
    </Card>
  );
}
