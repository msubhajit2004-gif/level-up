"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  WATER_QUICK_ADD_ML,
  addRoutineStep,
  addWater,
  createRoutine,
  deleteRoutine,
  deleteRoutineStep,
  deleteSleep,
  deleteWater,
  fetchRoutines,
  fetchSleep,
  fetchWaterByDay,
  fetchWaterDay,
  fetchWaterGoal,
  formatDuration,
  logSleep,
  setStepChecked,
  setWaterGoal,
  sleepStats,
  validateRequiredText,
  validateWaterGoalMl,
  validateWaterMl,
  waterProgress,
} from "@levelup/shared";
import { Card, Empty, MiniStat, PageTitle, ProgressBar } from "@/components/ui";
import { Ring } from "@/components/charts";
import { fmtDay } from "@/lib/format";
import { useAction, useSupabase, useToday } from "@/lib/hooks";
import type { MouseEvent as ReactMouseEvent } from "react";
import ParticleButton from "@/components/ParticleButton";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const wd = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return WD[new Date(y, m - 1, d).getDay()];
};

export function LifestyleView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);

  // ---------------- sleep
  const sleep = useQuery({ queryKey: ["sleep", userId], queryFn: () => fetchSleep(supabase, userId) });
  const [bed, setBed] = useState("");
  const [wake, setWake] = useState("");
  const [quality, setQuality] = useState("");
  const [sleepErr, setSleepErr] = useState<string | null>(null);
  const saveSleep = useAction((v: { bed: string; wake: string; q: number | null }) => logSleep(supabase, v.bed, v.wake, v.q), () => {
    setBed("");
    setWake("");
    return "Sleep saved";
  });
  const removeSleep = useAction((id: string) => deleteSleep(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  // ---------------- water
  const waterToday = useQuery({ queryKey: ["waterDay", userId, today], queryFn: () => fetchWaterDay(supabase, userId, today!), enabled: !!today });
  const waterWeek = useQuery({ queryKey: ["waterWeek", userId], queryFn: () => fetchWaterByDay(supabase, 7) });
  const goalQ = useQuery({ queryKey: ["waterGoal", userId], queryFn: () => fetchWaterGoal(supabase, userId) });
  const [ml, setMl] = useState("");
  const [goalIn, setGoalIn] = useState("");
  const [waterErr, setWaterErr] = useState<string | null>(null);
  const drink = useAction((amount: number) => addWater(supabase, userId, today!, amount), (_r, amount) => `+${amount} ml`);
  const undoDrink = useAction((id: string) => deleteWater(supabase, id), () => ({ kind: "info" as const, message: "Entry removed" }));
  const saveGoal = useAction((v: number) => setWaterGoal(supabase, userId, v), () => {
    setGoalIn("");
    return "Water goal saved";
  });

  // ---------------- routines
  const routines = useQuery({ queryKey: ["routines", userId, today], queryFn: () => fetchRoutines(supabase, userId, today!), enabled: !!today });
  const [rName, setRName] = useState("");
  const [rPeriod, setRPeriod] = useState<"morning" | "evening" | "custom">("morning");
  const [rErr, setRErr] = useState<string | null>(null);
  const [stepText, setStepText] = useState<Record<string, string>>({});
  const addRoutine = useAction((v: { name: string; period: "morning" | "evening" | "custom" }) => createRoutine(supabase, userId, v.name, v.period), () => {
    setRName("");
    return "Routine added";
  });
  const removeRoutine = useAction((id: string) => deleteRoutine(supabase, id), () => ({ kind: "info" as const, message: "Routine deleted" }));
  const addStep = useAction((v: { routineId: string; title: string; position: number }) => addRoutineStep(supabase, userId, v.routineId, v.title, v.position), (_r, v) => {
    setStepText((p) => ({ ...p, [v.routineId]: "" }));
    return "Step added";
  });
  const removeStep = useAction((id: string) => deleteRoutineStep(supabase, id), () => undefined);
  const check = useAction((v: { stepId: string; checked: boolean }) => setStepChecked(supabase, userId, v.stepId, today!, v.checked), () => undefined);

  if (!today) return <p className="text-ink-2">Loading…</p>;

  function runSleep(e: ReactMouseEvent<HTMLButtonElement>) {
    const b = bed ? new Date(bed) : null;
    const w = wake ? new Date(wake) : null;
    let err: string | null = null;
    if (!b || !w || Number.isNaN(b.getTime()) || Number.isNaN(w.getTime())) err = "Enter both a bedtime and a wake-up time";
    else if (w <= b) err = "Wake-up time must be after bedtime";
    else if (w.getTime() - b.getTime() < 15 * 60_000 || w.getTime() - b.getTime() > 20 * 3_600_000) err = "Sleep must be between 15 minutes and 20 hours";
    else if (w.getTime() > Date.now() + 10 * 60_000) err = "Wake-up time cannot be in the future";
    else if (w.getTime() < Date.now() - 30 * 86_400_000) err = "Sleep can only be logged for the last 30 days";
    setSleepErr(err);
    if (err || !b || !w) {
      e.preventDefault();
      return;
    }
    return saveSleep.mutateAsync({ bed: b.toISOString(), wake: w.toISOString(), q: quality ? Number(quality) : null });
  }

  const nights = sleep.data ?? [];
  const stats = sleepStats(nights.slice(0, 7));
  const total = (waterToday.data ?? []).reduce((a, w) => a + w.ml, 0);
  const goal = goalQ.data ?? null;
  const maxWeek = Math.max(1, goal ?? 0, ...(waterWeek.data ?? []).map((d) => d.ml));

  return (
    <>
      <PageTitle title="Lifestyle" subtitle="Sleep, water and routines." />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Sleep">
          {stats.nights > 0 ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <MiniStat label="Average" value={formatDuration(stats.avgMinutes)} hint={`last ${stats.nights} nights`} />
                <MiniStat label="Quality" value={stats.avgQuality != null ? `${stats.avgQuality}/5` : "—"} hint="average" />
                <MiniStat label="Bedtime" value={stats.bedtimeSpreadMin != null ? `±${stats.bedtimeSpreadMin} min` : "—"} hint="varies by" />
              </div>
              <p className="sr-only">
                Last {stats.nights} nights: average {formatDuration(stats.avgMinutes)}
                {stats.avgQuality != null ? `, quality ${stats.avgQuality}/5` : ""}
                {stats.bedtimeSpreadMin != null ? `, bedtime varies by about ${stats.bedtimeSpreadMin} min` : ""}.
              </p>
              <div className="relative mt-4" role="img" aria-label="Hours slept over the last nights">
                <div className="flex h-28 items-end gap-2">
                  {[...nights.slice(0, 7)].reverse().map((n) => {
                    const h = n.duration_min / 60;
                    const enough = h >= 7;
                    return (
                      <div key={n.id} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={`${fmtDay(n.day, true)}: ${formatDuration(n.duration_min)}`}>
                        <span className="num text-[11px] text-ink-2">{h.toFixed(1)}</span>
                        <div className="flex min-h-0 w-full flex-1 items-end">
                          <div className={`w-full rounded-t-sm ${enough ? "bg-neon-400" : "bg-white/25"}`} style={{ height: `${Math.min(100, (h / 10) * 100)}%` }} />
                        </div>
                        <span className="text-[11px] text-ink-2">{wd(n.day)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="mt-1 text-[11px] text-ink-2">Bars are hours slept (scale to 10 h); brighter bars are 7 h or more.</p>
            </>
          ) : (
            <div className="mb-3"><Empty>No sleep logged yet.</Empty></div>
          )}
          <form onSubmit={(e) => e.preventDefault()} noValidate className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="label">
              Went to bed
              <input type="datetime-local" className="input mt-1" value={bed} onChange={(e) => setBed(e.target.value)} />
            </label>
            <label className="label">
              Woke up
              <input type="datetime-local" className="input mt-1" value={wake} onChange={(e) => setWake(e.target.value)} />
            </label>
            <label className="label">
              Quality (optional)
              <select className="input mt-1" value={quality} onChange={(e) => setQuality(e.target.value)}>
                <option value="">Not rated</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <ParticleButton type="submit" className="self-end" pendingLabel="Saving" successLabel="Sleep saved" onClick={runSleep}>
              Save sleep
            </ParticleButton>
            {sleepErr && <p className="text-xs text-red-300 sm:col-span-2">{sleepErr}</p>}
            <p className="text-xs text-ink-3 sm:col-span-2">The night is filed under the day you woke up. One entry per day; saving again replaces it.</p>
          </form>
          <ul className="mt-3 divide-y divide-white/10">
            {nights.slice(0, 7).map((n) => (
              <li key={n.id} className="num flex items-center justify-between text-sm text-ink">
                <span>{fmtDay(n.day)}: {formatDuration(n.duration_min)}{n.quality ? ` · quality ${n.quality}` : ""}</span>
                <button className="btn-text" onClick={() => removeSleep.mutate(n.id)}>Delete</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Water">
          <div className="flex items-center gap-4">
            {goal ? (
              <Ring value={waterProgress(total, goal)} size={96} stroke={10} color="rgb(var(--neon-400))" label="Share of water goal">
                <span className="num text-xl font-medium">{Math.round(waterProgress(total, goal) * 100)}%</span>
                <span className="text-[11px] text-ink-2">of goal</span>
              </Ring>
            ) : null}
            <div className="min-w-0">
              <p className="num text-4xl font-medium leading-tight">{total.toLocaleString()} <span className="text-lg font-medium text-ink-2">ml</span></p>
              {goal ? (
                <p className="num text-sm text-ink-2">goal {goal.toLocaleString()} · {total >= goal ? "reached" : `${(goal - total).toLocaleString()} ml to go`}</p>
              ) : (
                <p className="mt-1 text-xs text-ink-2">Set a daily goal below to track progress.</p>
              )}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {WATER_QUICK_ADD_ML.map((a) => (
              <button key={a} className="btn-ghost" disabled={drink.isPending} onClick={() => drink.mutate(a)}>+{a} ml</button>
            ))}
          </div>
          <form
            noValidate
            className="mt-3 flex gap-2"
            onSubmit={(e) => e.preventDefault()}
          >
            <input className="input" inputMode="numeric" placeholder="Custom amount (ml)" aria-label="Custom amount in ml" value={ml} onChange={(e) => setMl(e.target.value)} />
            <ParticleButton
              type="submit"
              className="whitespace-nowrap"
              pendingLabel="Adding"
              successLabel="Added"
              onClick={(e) => {
                const v = validateWaterMl(ml);
                setWaterErr(v.error);
                if (v.value == null) {
                  e.preventDefault();
                  return;
                }
                const done = drink.mutateAsync(v.value);
                setMl("");
                return done;
              }}
            >
              Add
            </ParticleButton>
          </form>
          <form
            noValidate
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const v = validateWaterGoalMl(goalIn);
              setWaterErr(v.error);
              if (v.value != null) saveGoal.mutate(v.value);
            }}
          >
            <input className="input" inputMode="numeric" placeholder={goal ? `Goal: ${goal} ml` : "Daily goal (ml)"} aria-label="Daily water goal in ml" value={goalIn} onChange={(e) => setGoalIn(e.target.value)} />
            <button className="btn-ghost whitespace-nowrap">Set goal</button>
          </form>
          {waterErr && <p className="mt-1 text-xs text-red-300">{waterErr}</p>}
          <p className="mt-5 text-[11px] font-medium  text-ink-2">
            Last 7 days{goal ? ` · goal met ${(waterWeek.data ?? []).filter((d) => d.ml >= goal).length} of ${(waterWeek.data ?? []).length}` : ""}
          </p>
          <div className="relative mt-2" role="img" aria-label="Water over the last 7 days">
            <div className="flex h-24 items-end gap-2">
              {(waterWeek.data ?? []).map((d) => (
                <div key={d.day} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={`${fmtDay(d.day, true)}: ${d.ml} ml`}>
                  <div className="flex min-h-0 w-full flex-1 items-end">
                    <div className={`w-full rounded-t-sm ${goal && d.ml >= goal ? "bg-neon-400" : "bg-white/25"}`} style={{ height: `${(d.ml / maxWeek) * 100}%`, minHeight: 3 }} />
                  </div>
                  <span className={`text-[11px] ${d.day === today ? "font-medium text-white" : "text-ink-2"}`}>{d.day === today ? "Today" : wd(d.day)}</span>
                </div>
              ))}
            </div>
            {goal ? <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-emerald-400/60" style={{ bottom: `calc(1.3rem + (100% - 1.3rem) * ${goal / maxWeek})` }} /> : null}
          </div>
          <ul className="mt-3 divide-y divide-white/10">
            {(waterToday.data ?? []).slice(0, 5).map((w) => (
              <li key={w.id} className="num flex items-center justify-between text-sm text-ink">
                <span>{w.ml} ml</span>
                <button className="btn-text" onClick={() => undoDrink.mutate(w.id)}>Undo</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Daily routines" className="lg:col-span-2">
          <form
            noValidate
            className="mb-4 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const err = validateRequiredText("Name", rName, 60);
              setRErr(err);
              if (!err) addRoutine.mutate({ name: rName, period: rPeriod });
            }}
          >
            <input className="input !w-auto min-w-0 flex-1" placeholder="e.g. Morning routine" aria-label="Routine name" value={rName} onChange={(e) => setRName(e.target.value)} />
            <select className="input !w-auto" aria-label="Time of day" value={rPeriod} onChange={(e) => setRPeriod(e.target.value as typeof rPeriod)}>
              <option value="morning">Morning</option>
              <option value="evening">Evening</option>
              <option value="custom">Any time</option>
            </select>
            <button className="btn">New routine</button>
          </form>
          {rErr && <p className="mb-2 text-xs text-red-300">{rErr}</p>}
          {routines.data?.routines.length === 0 && <p className="text-sm text-ink-2">No routines yet. Up to 10, with up to 20 steps each.</p>}
          <div className="grid gap-3 md:grid-cols-2">
            {(routines.data?.routines ?? []).map((r) => {
              const done = r.steps.filter((s) => routines.data!.checked.has(s.id)).length;
              return (
                <div key={r.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-medium">{r.name} <span className="text-xs font-normal text-ink-3">· {r.period}</span></h3>
                    <button className="btn-text" onClick={() => removeRoutine.mutate(r.id)}>Delete</button>
                  </div>
                  {r.steps.length > 0 && <div className="mb-2"><ProgressBar value={done / r.steps.length} /><p className="mt-1 text-[11px] text-ink-3">{done} of {r.steps.length} today</p></div>}
                  <ul className="space-y-1">
                    {r.steps.map((s) => (
                      <li key={s.id} className="flex min-h-11 items-center gap-3 text-sm">
                        <label className="-mx-2 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center">
                          <input type="checkbox" className="h-5 w-5 cursor-pointer accent-neon-500" aria-label={s.title} checked={routines.data!.checked.has(s.id)} onChange={(e) => check.mutate({ stepId: s.id, checked: e.target.checked })} />
                        </label>
                        <span className={`min-w-0 flex-1 ${routines.data!.checked.has(s.id) ? "text-ink-2 line-through decoration-white/30" : ""}`}>{s.title}</span>
                        <button className="btn-text" onClick={() => removeStep.mutate(s.id)}>Remove</button>
                      </li>
                    ))}
                  </ul>
                  <form
                    noValidate
                    className="mt-2 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const text = stepText[r.id] ?? "";
                      if (!validateRequiredText("Step", text, 80)) addStep.mutate({ routineId: r.id, title: text, position: r.steps.length });
                    }}
                  >
                    <input className="input" placeholder="Add a step" aria-label={`New step for ${r.name}`} value={stepText[r.id] ?? ""} onChange={(e) => setStepText({ ...stepText, [r.id]: e.target.value })} />
                    <button className="btn-ghost shrink-0">Add</button>
                  </form>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}
