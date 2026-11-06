"use client";

import { useState, type FormEvent } from "react";
import {
  WORKOUT_KINDS,
  addDays,
  deleteMeasurement,
  deleteWeightLog,
  deleteWorkout,
  describeWorkoutResult,
  isValidISODate,
  logMeasurements,
  logWeight,
  logWorkout,
  validateMeasurementCm,
  validateWeightKg,
  validateWorkout,
  type WorkoutKind,
} from "@levelup/shared";
import { Card, Empty, MiniStat, PageTitle, Stat } from "@/components/ui";
import { BarChart, LineChart } from "@/components/charts";
import { fmtDay, fmtDelta, fmtNum } from "@/lib/format";
import { useAction, useActiveBodyGoal, useMeasurements, useRecentSteps, useSupabase, useToday, useWeightLogs, useWorkouts, useXpRules } from "@/lib/hooks";
import type { MouseEvent as ReactMouseEvent } from "react";
import ParticleButton from "@/components/ParticleButton";

const MEASURE_FIELDS = [
  ["waist", "Waist"],
  ["chest", "Chest"],
  ["hips", "Hips"],
  ["arm", "Arm"],
  ["thigh", "Thigh"],
  ["neck", "Neck"],
] as const;

const fmt = (n: number, d = 1) => fmtNum(n, d);

function DateField({ value, onChange, max, label }: { value: string; onChange: (v: string) => void; max: string; label: string }) {
  return (
    <label className="label">
      {label}
      <input type="date" className="input mt-1" value={value} max={max} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function FitnessView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);
  const weights = useWeightLogs(userId, today);
  const measures = useMeasurements(userId, today);
  const workouts = useWorkouts(userId, today);
  const steps = useRecentSteps(userId, today);
  const rules = useXpRules();
  const bodyGoal = useActiveBodyGoal(userId);

  // ---- weight
  const [wDay, setWDay] = useState("");
  const [wKg, setWKg] = useState("");
  const [wErr, setWErr] = useState<string | null>(null);
  const saveWeight = useAction(
    ({ day, kg }: { day: string; kg: number }) => logWeight(supabase, day, kg),
    () => {
      setWKg("");
      return "Weight saved";
    },
  );
  const delWeight = useAction((id: string) => deleteWeightLog(supabase, id), () => ({ kind: "info" as const, message: "Weight entry deleted" }));

  // ---- measurements
  const [mDay, setMDay] = useState("");
  const [mVals, setMVals] = useState<Record<string, string>>({});
  const [mErr, setMErr] = useState<string | null>(null);
  const saveMeasures = useAction(
    ({ day, v }: { day: string; v: Record<string, number | null> }) => logMeasurements(supabase, day, v),
    () => {
      setMVals({});
      return "Measurements saved";
    },
  );
  const delMeasure = useAction((id: string) => deleteMeasurement(supabase, id), () => ({ kind: "info" as const, message: "Measurements deleted" }));

  // ---- workouts
  const [kind, setKind] = useState<WorkoutKind>("strength");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("");
  const [notes, setNotes] = useState("");
  const [wkDay, setWkDay] = useState("");
  const [wkErrors, setWkErrors] = useState<Record<string, string>>({});
  const [measureKey, setMeasureKey] = useState<(typeof MEASURE_FIELDS)[number][0]>("waist");
  const saveWorkout = useAction(
    (w: { kind: WorkoutKind; title: string; duration_min: number; notes: string | null; day: string | null }) => logWorkout(supabase, w),
    (r, v) => {
      setTitle("");
      setDuration("");
      setNotes("");
      return describeWorkoutResult(r, v.duration_min, today ?? r.day);
    },
  );
  const delWorkout = useAction((id: string) => deleteWorkout(supabase, id), () => ({ kind: "info" as const, message: "Workout deleted (its XP was removed)" }));

  if (!today) return <p className="text-white/65">Loading…</p>;
  const effW = wDay || today;
  const effM = mDay || today;
  const effWk = wkDay || today;

  function submitWeight(e: FormEvent) {
    e.preventDefault();
    const r = validateWeightKg(wKg);
    const dayOk = isValidISODate(effW);
    setWErr(r.error ?? (dayOk ? null : "Pick a valid date"));
    if (r.value != null && dayOk) saveWeight.mutate({ day: effW, kg: r.value });
  }
  function submitMeasures(e: FormEvent) {
    e.preventDefault();
    const parsed: Record<string, number | null> = {};
    let err: string | null = null;
    for (const [key, label] of MEASURE_FIELDS) {
      const r = validateMeasurementCm(mVals[key] ?? "");
      if (r.error) err = `${label}: ${r.error}`;
      parsed[key] = r.value;
    }
    if (!err && Object.values(parsed).every((v) => v == null)) err = "Enter at least one measurement";
    if (!err && !isValidISODate(effM)) err = "Pick a valid date";
    setMErr(err);
    if (!err) saveMeasures.mutate({ day: effM, v: parsed });
  }
  /** Validates exactly as before; a failed validation cancels the click (the form already shows its messages). */
  function runWorkout(e: ReactMouseEvent<HTMLButtonElement>) {
    const r = validateWorkout({ title, duration, notes });
    setWkErrors(Object.fromEntries(r.errors.map((x) => [x.field, x.message])));
    if (!r.value) {
      e.preventDefault();
      return;
    }
    return saveWorkout.mutateAsync({ kind, ...r.value, day: effWk === today ? null : effWk });
  }

  // ---- derived (weights and measurements arrive newest first)
  const weightList = weights.data ?? [];
  const weightPoints = [...weightList].reverse().slice(-60).map((w) => ({ label: w.day, value: Number(w.weight_kg) }));
  const latest = weightList[0];
  const prev = weightList[1];
  const oldest = weightList[weightList.length - 1];
  const lowest = weightList.length ? Math.min(...weightList.map((w) => Number(w.weight_kg))) : null;
  const goalKg = bodyGoal.data ? Number(bodyGoal.data.target_weight_kg) : null;
  const sinceFirst = latest && oldest && latest.id !== oldest.id ? Number(latest.weight_kg) - Number(oldest.weight_kg) : null;

  const measureList = measures.data ?? [];
  const mVal = (row: (typeof measureList)[number] | undefined, k: string) => {
    const v = row ? (row as unknown as Record<string, unknown>)[`${k}_cm`] : null;
    return v == null ? null : Number(v);
  };
  const measureSeries = (k: string) =>
    [...measureList].reverse().flatMap((m) => {
      const v = mVal(m, k);
      return v == null ? [] : [{ label: m.day, value: v }];
    });

  const workoutRule = rules.data?.find((r) => r.source === "workout");
  const weekFrom = addDays(today, -6);
  const weekWorkouts = (workouts.data ?? []).filter((w) => w.day >= weekFrom);
  const weekMinutes = weekWorkouts.reduce((a, w) => a + w.duration_min, 0);
  const stepRows = [...(steps.data ?? [])].sort((a, b) => a.day.localeCompare(b.day));
  const avgSteps = stepRows.length ? Math.round(stepRows.reduce((a, s) => a + s.steps, 0) / stepRows.length) : null;

  return (
    <>
      <PageTitle title="Fitness" subtitle="Weight, body measurements, workouts and steps." />
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card title="Weight">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            {latest ? (
              <Stat
                value={fmt(Number(latest.weight_kg), 1)}
                unit="kg"
                caption={prev ? `${fmtDelta(Number(latest.weight_kg) - Number(prev.weight_kg), "kg")} since ${fmtDay(prev.day)}` : `Logged ${fmtDay(latest.day)}`}
              />
            ) : (
              <p className="text-sm text-white/65">No weight logged yet.</p>
            )}
            {latest && (
              <div className="grid grid-cols-3 gap-2">
                <MiniStat label="Change" value={sinceFirst == null ? "—" : fmtDelta(sinceFirst, "kg")} hint={oldest ? `since ${fmtDay(oldest.day)}` : undefined} />
                <MiniStat label="Lowest" value={lowest != null ? `${fmt(lowest, 1)} kg` : "—"} />
                <MiniStat label="Goal" value={goalKg != null ? `${fmt(goalKg, 1)} kg` : "—"} hint={goalKg != null ? `${fmt(Math.abs(Number(latest.weight_kg) - goalKg), 1)} kg to go` : "no body goal"} />
              </div>
            )}
          </div>
          <div className="mt-4">
            <LineChart points={weightPoints} unit="kg" height={170} target={goalKg} targetLabel={goalKg != null ? `Goal ${fmt(goalKg, 1)}` : undefined} />
          </div>
          <form onSubmit={submitWeight} noValidate className="mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="label">
                Weight (kg)
                <input className="input mt-1" inputMode="decimal" placeholder="e.g. 78.4" value={wKg} onChange={(e) => setWKg(e.target.value)} />
              </label>
              <DateField label="Date" value={effW} onChange={setWDay} max={today} />
            </div>
            {wErr && <p className="text-xs text-red-300">{wErr}</p>}
            <button className="btn w-full" disabled={saveWeight.isPending}>Save weight</button>
            <p className="text-xs text-white/60">One entry per day; saving the same day again replaces it.</p>
          </form>
          <ul className="mt-3 divide-y divide-white/10">
            {weightList.slice(0, 5).map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 py-0.5 text-sm">
                <span className="num text-white/80">
                  {fmtDay(w.day, true)}: <strong className="font-semibold text-white">{fmt(Number(w.weight_kg), 1)} kg</strong>
                </span>
                <button className="btn-text" onClick={() => delWeight.mutate(w.id)}>Delete</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Body measurements (cm)">
          {measureList[0] ? (
            <>
              <div role="tablist" aria-label="Measurement to chart" className="mb-3 flex flex-wrap gap-1.5">
                {MEASURE_FIELDS.map(([k, l]) => {
                  const latestVal = mVal(measureList.find((m) => mVal(m, k) != null), k);
                  return (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={measureKey === k}
                      onClick={() => setMeasureKey(k)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                        measureKey === k ? "border-neon-400/50 bg-neon-400/15 text-neon-200" : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"
                      }`}
                    >
                      {l}
                      <span className="num ml-1.5 text-white/55">{latestVal == null ? "—" : fmt(latestVal, 1)}</span>
                    </button>
                  );
                })}
              </div>
              {(() => {
                const series = measureSeries(measureKey);
                const label = MEASURE_FIELDS.find(([k]) => k === measureKey)![1];
                const last = series[series.length - 1];
                const change = series.length > 1 ? last.value - series[0].value : null;
                return series.length ? (
                  <>
                    <div className="mb-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
                      <Stat value={fmt(last.value, 1)} unit="cm" caption={`${label} · ${fmtDay(last.label, true)}`} />
                      <p className={`num text-sm font-medium ${change == null || change === 0 ? "text-white/65" : change < 0 ? "text-emerald-300" : "text-amber-300"}`}>
                        {change == null ? "First entry" : `${fmtDelta(change, "cm")} since ${fmtDay(series[0].label)}`}
                      </p>
                    </div>
                    <LineChart points={series} unit="cm" height={230} />
                  </>
                ) : (
                  <Empty>No {label.toLowerCase()} entries yet.</Empty>
                );
              })()}
            </>
          ) : (
            <Empty>No measurements yet.</Empty>
          )}
          <form onSubmit={submitMeasures} noValidate className="mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {MEASURE_FIELDS.map(([key, label]) => (
                <label key={key} className="label">
                  {label}
                  <input className="input mt-1" inputMode="decimal" value={mVals[key] ?? ""} onChange={(e) => setMVals({ ...mVals, [key]: e.target.value })} />
                </label>
              ))}
              <DateField label="Date" value={effM} onChange={setMDay} max={today} />
            </div>
            {mErr && <p className="text-xs text-red-300">{mErr}</p>}
            <button className="btn w-full" disabled={saveMeasures.isPending}>Save measurements</button>
            <p className="text-xs text-white/60">Leave a field empty to skip it. Saving a day replaces that day&apos;s set.</p>
          </form>
          <ul className="mt-3 divide-y divide-white/10">
            {measureList.slice(0, 4).map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-0.5 text-sm text-white/80">
                <span>{fmtDay(m.day, true)}</span>
                <button className="btn-text" onClick={() => delMeasure.mutate(m.id)}>Delete</button>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Log a workout" className="lg:col-span-2">
          <div className="mb-3 grid grid-cols-2 gap-2 sm:max-w-md">
            <MiniStat label="Last 7 days" value={`${weekWorkouts.length} workouts`} />
            <MiniStat label="Time trained" value={`${weekMinutes} min`} />
          </div>
          <p className="mb-3 text-xs text-white/65">
            {workoutRule
              ? `+${workoutRule.amount} XP per workout of 10+ minutes logged for today, up to ${workoutRule.daily_cap} XP per 24 hours. Back-dated workouts are recorded without XP.`
              : ""}
          </p>
          <form onSubmit={(e) => e.preventDefault()} noValidate className="grid gap-2 sm:grid-cols-2 md:grid-cols-4">
            <label className="label">
              Type
              <select className="input mt-1" value={kind} onChange={(e) => setKind(e.target.value as WorkoutKind)}>
                {WORKOUT_KINDS.map((k) => (
                  <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>
                ))}
              </select>
            </label>
            <label className="label sm:col-span-1 md:col-span-2">
              Name
              <input className="input mt-1" placeholder="e.g. Push day" value={title} onChange={(e) => setTitle(e.target.value)} />
              {wkErrors.title && <span className="text-red-300">{wkErrors.title}</span>}
            </label>
            <label className="label">
              Minutes
              <input className="input mt-1" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} />
              {wkErrors.duration && <span className="text-red-300">{wkErrors.duration}</span>}
            </label>
            <label className="label sm:col-span-1 md:col-span-3">
              Notes (optional)
              <input className="input mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} />
              {wkErrors.notes && <span className="text-red-300">{wkErrors.notes}</span>}
            </label>
            <DateField label="Date" value={effWk} onChange={setWkDay} max={today} />
            <ParticleButton type="submit" className="sm:col-span-2 md:col-span-4" animateWidth={false} pendingLabel="Saving" successLabel="Workout saved" onClick={runWorkout}>
              Log workout
            </ParticleButton>
          </form>

          <ul className="mt-4 space-y-2">
            {(workouts.data ?? []).slice(0, 8).map((w) => (
              <li key={w.id} className="row flex-wrap sm:flex-nowrap">
                <span className="chip capitalize">{w.kind}</span>
                <span className="min-w-0 flex-1 truncate text-sm">{w.title}</span>
                <span className="num text-xs text-white/65">{w.duration_min} min · {fmtDay(w.day)}</span>
                <button className="btn-text" onClick={() => delWorkout.mutate(w.id)}>Delete</button>
              </li>
            ))}
            {workouts.data && workouts.data.length === 0 && <li><Empty>No workouts logged yet.</Empty></li>}
          </ul>
        </Card>

        <Card title="Activity: last 30 days of steps" className="lg:col-span-2">
          {stepRows.length === 0 ? (
            <Empty>No steps logged yet. Log today&apos;s steps on the dashboard.</Empty>
          ) : (
            <>
              <p className="num mb-3 text-sm text-white/75">
                Average <strong className="font-semibold text-white">{avgSteps?.toLocaleString()}</strong> steps across {stepRows.length} logged days.
              </p>
              <BarChart title="Daily steps" unit="steps" points={stepRows.map((s) => ({ label: s.day, value: s.steps }))} color="bg-neon-500/70" height={110} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
