"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  addDays,
  FOCUS_MIN_XP_MINUTES,
  FOCUS_PRESETS,
  abandonFocus,
  completeFocus,
  fetchActiveFocus,
  fetchFocusMinutes,
  fetchSubjects,
  fetchTasks,
  focusCanComplete,
  focusProgress,
  focusRemainingSeconds,
  formatClock,
  nextBreakMinutes,
  startFocus,
  validateRequiredInt,
} from "@levelup/shared";
import { BarChart, Ring } from "@/components/charts";
import { Card, Empty, MiniStat } from "@/components/ui";
import { useAction, useNow, useSupabase, useXpRules } from "@/lib/hooks";
import ParticleButton from "@/components/ParticleButton";

export function FocusPanel({ userId, today }: { userId: string; today: string }) {
  const supabase = useSupabase();
  const now = useNow(1000);
  const rules = useXpRules();
  const active = useQuery({ queryKey: ["focus", userId], queryFn: () => fetchActiveFocus(supabase, userId) });
  const minutes = useQuery({ queryKey: ["focusMinutes", userId], queryFn: () => fetchFocusMinutes(supabase, 14) });
  const subjects = useQuery({ queryKey: ["subjects", userId], queryFn: () => fetchSubjects(supabase, userId) });
  const tasks = useQuery({ queryKey: ["tasks", userId], queryFn: () => fetchTasks(supabase, userId) });

  const [planned, setPlanned] = useState("25");
  const [subject, setSubject] = useState("");
  const [task, setTask] = useState("");
  const [err, setErr] = useState<string | null>(null);
  // Breaks are a local convenience only; they are never recorded or rewarded.
  const [blocks, setBlocks] = useState(0);
  const [breakEnds, setBreakEnds] = useState<number | null>(null);

  const start = useAction(
    (v: { m: number; s: string | null; t: string | null }) => startFocus(supabase, v.m, v.s, v.t),
    () => ({ kind: "info" as const, message: "Focus session started. The timer follows the server clock" }),
  );
  const complete = useAction(
    (id: string) => completeFocus(supabase, id),
    (r) => {
      if (!r.already_completed) {
        const next = blocks + 1;
        setBlocks(next);
        setBreakEnds(Date.now() + nextBreakMinutes(next) * 60_000);
      }
      if (r.xp_awarded > 0) return { kind: "success" as const, message: `Session complete. +${r.xp_awarded} XP` };
      if (r.late) return { kind: "info" as const, message: "Recorded, but it was finished too long after the timer ended to earn XP" };
      return { kind: "info" as const, message: "Session recorded. No XP (sessions under 15 minutes, or the daily cap, earn none)" };
    },
  );
  const abandon = useAction((id: string) => abandonFocus(supabase, id), () => ({ kind: "info" as const, message: "Session abandoned" }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const m = validateRequiredInt("Minutes", planned, 5, 120);
    setErr(m.error);
    if (m.value != null) start.mutate({ m: m.value, s: subject || null, t: task || null });
  }

  const [finishing, setFinishing] = useState<typeof active.data>(undefined);
  const a = active.data ?? finishing;
  const remaining = a ? focusRemainingSeconds(a.started_at, a.planned_minutes, now) : 0;
  const breakLeft = breakEnds ? Math.max(0, Math.ceil((breakEnds - now.getTime()) / 1000)) : 0;
  const xp = rules.data?.find((r) => r.source === "study");
  const todayMin = (minutes.data ?? []).find((d) => d.day === today)?.minutes ?? 0;
  const days = minutes.data ?? [];
  const weekFrom = addDays(today, -6);
  const weekMin = days.filter((d) => d.day >= weekFrom).reduce((a, d) => a + d.minutes, 0);
  const totalMin = days.reduce((a, d) => a + d.minutes, 0);
  const studyDays = days.filter((d) => d.minutes > 0).length;
  const avgMin = studyDays ? Math.round(totalMin / studyDays) : 0;
  const bestMin = Math.max(0, ...days.map((d) => d.minutes));
  const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title="Pomodoro focus timer">
        {a ? (
          <>
            <div className="flex justify-center py-2">
              <Ring value={focusProgress(a.started_at, a.planned_minutes, now)} size={220} stroke={12} label="Focus session progress">
                <span className="num text-5xl font-semibold">{formatClock(remaining)}</span>
                <span className="mt-1 text-xs text-white/65">{a.planned_minutes} minute session</span>
              </Ring>
            </div>
            <p className="mb-3 mt-2 text-center text-xs text-white/65">
              {a.planned_minutes} minute session. You can finish once 95% of the time has passed on the server.
            </p>
            <div className="flex gap-2">
              <ParticleButton
                className="flex-1"
                animateWidth={false}
                disabled={!focusCanComplete(a.started_at, a.planned_minutes, now)}
                pendingLabel="Completing"
                successLabel="Session complete"
                onClick={() => {
                  setFinishing(a);
                  return complete.mutateAsync(a.id);
                }}
                onSuccess={() => setTimeout(() => setFinishing(undefined), 1500)}
                onError={() => setFinishing(undefined)}
              >
                Complete session
              </ParticleButton>
              <button className="btn-ghost" onClick={() => abandon.mutate(a.id)}>Abandon</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Presets">
              {FOCUS_PRESETS.map((m) => (
                <button type="button" key={m} aria-pressed={planned === String(m)} onClick={() => setPlanned(String(m))} className={`min-h-11 rounded-xl border px-4 text-sm font-semibold transition ${planned === String(m) ? "border-neon-400/60 bg-neon-400/10 text-neon-200" : "border-white/20 text-white/75 hover:bg-white/10"}`}>
                  {m} min
                </button>
              ))}
            </div>
            <label className="label">
              Minutes (5 to 120)
              <input className="input mt-1" inputMode="numeric" value={planned} onChange={(e) => setPlanned(e.target.value)} />
            </label>
            {err && <p className="text-xs text-red-300">{err}</p>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="label">
                Subject (optional)
                <select className="input mt-1" value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">None</option>
                  {(subjects.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="label">
                Task (optional)
                <select className="input mt-1" value={task} onChange={(e) => setTask(e.target.value)}>
                  <option value="">None</option>
                  {(tasks.data ?? []).filter((t) => !t.done_at).slice(0, 100).map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </label>
            </div>
            <button className="btn w-full" disabled={start.isPending}>Start focus session</button>
            {breakLeft > 0 && (
              <p className="text-center text-sm text-emerald-300">Break: {formatClock(breakLeft)} (not recorded)</p>
            )}
          </form>
        )}
        <p className="mt-4 text-xs text-white/65">
          {xp ? `+${xp.amount} XP per completed session of ${FOCUS_MIN_XP_MINUTES}+ minutes, up to ${xp.daily_cap} XP per 24 hours. ` : ""}
          The server times every session, so editing the clock does not help. Starting and then waiting still earns XP whether or not you studied,
          so treat it as an honest-effort tool, not proof.
        </p>
      </Card>

      <Card title="Study time">
        <p className="num text-4xl font-semibold leading-tight">{todayMin} <span className="text-lg font-medium text-white/65">min today</span></p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <MiniStat label="Last 7 days" value={hm(weekMin)} />
          <MiniStat label="Daily average" value={hm(avgMin)} hint="on study days" />
          <MiniStat label="Best day" value={hm(bestMin)} />
        </div>
        <div className="mt-4">
          {days.length > 0 && <BarChart title="Last 14 days" unit="min" points={days.map((d) => ({ label: d.day, value: d.minutes }))} color="bg-neon-500/70" height={120} />}
        </div>
        {minutes.data?.length === 0 && <Empty>No completed sessions yet.</Empty>}
        {minutes.error && <p className="text-sm text-red-300">Could not load study time.</p>}
        <p className="mt-2 text-xs text-white/65">Completed sessions only.</p>
      </Card>
    </div>
  );
}
