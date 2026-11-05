import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import {
  HISTORY_DAYS,
  WORKOUT_KINDS,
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
import { Button, Field, GlassCard, PageTitle } from "../components/ui";
import { useAction, useMeasurements, useRecentSteps, useToday, useWeightLogs, useWorkouts, useXpRules } from "../lib/hooks";
import { supabase } from "../lib/supabase";

const MEASURE_FIELDS = [
  ["waist", "Waist"],
  ["chest", "Chest"],
  ["hips", "Hips"],
  ["arm", "Arm"],
  ["thigh", "Thigh"],
  ["neck", "Neck"],
] as const;

const fmt = (n: number, d = 1) => n.toLocaleString(undefined, { maximumFractionDigits: d });

export function FitnessScreen({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);
  const weights = useWeightLogs(userId, today);
  const measures = useMeasurements(userId, today);
  const workouts = useWorkouts(userId, today);
  const steps = useRecentSteps(userId, today);
  const rules = useXpRules();

  const [wDay, setWDay] = useState("");
  const [wKg, setWKg] = useState("");
  const [wErr, setWErr] = useState<string | undefined>();
  const saveWeight = useAction(({ day, kg }: { day: string; kg: number }) => logWeight(supabase, day, kg), () => {
    setWKg("");
    return "Weight saved";
  });
  const delWeight = useAction((id: string) => deleteWeightLog(supabase, id), () => ({ kind: "info" as const, message: "Weight entry deleted" }));

  const [mDay, setMDay] = useState("");
  const [mVals, setMVals] = useState<Record<string, string>>({});
  const [mErr, setMErr] = useState<string | undefined>();
  const saveMeasures = useAction(({ day, v }: { day: string; v: Record<string, number | null> }) => logMeasurements(supabase, day, v), () => {
    setMVals({});
    return "Measurements saved";
  });
  const delMeasure = useAction((id: string) => deleteMeasurement(supabase, id), () => ({ kind: "info" as const, message: "Measurements deleted" }));

  const [kind, setKind] = useState<WorkoutKind>("strength");
  const [title, setTitle] = useState("");
  const [duration, setDuration] = useState("");
  const [notes, setNotes] = useState("");
  const [wkDay, setWkDay] = useState("");
  const [wkErrors, setWkErrors] = useState<Record<string, string>>({});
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

  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;
  const effW = wDay || today;
  const effM = mDay || today;
  const effWk = wkDay || today;

  function submitWeight() {
    const r = validateWeightKg(wKg);
    const dayOk = isValidISODate(effW);
    const err = r.error ?? (dayOk ? undefined : "Use the date format YYYY-MM-DD");
    setWErr(err ?? undefined);
    if (r.value != null && dayOk) saveWeight.mutate({ day: effW, kg: r.value });
  }
  function submitMeasures() {
    const parsed: Record<string, number | null> = {};
    let err: string | undefined;
    for (const [key, label] of MEASURE_FIELDS) {
      const r = validateMeasurementCm(mVals[key] ?? "");
      if (r.error) err = `${label}: ${r.error}`;
      parsed[key] = r.value;
    }
    if (!err && Object.values(parsed).every((v) => v == null)) err = "Enter at least one measurement";
    if (!err && !isValidISODate(effM)) err = "Use the date format YYYY-MM-DD";
    setMErr(err);
    if (!err) saveMeasures.mutate({ day: effM, v: parsed });
  }
  function submitWorkout() {
    const r = validateWorkout({ title, duration, notes });
    const errs = Object.fromEntries(r.errors.map((x) => [x.field, x.message]));
    if (!isValidISODate(effWk)) errs.day = "Use the date format YYYY-MM-DD";
    setWkErrors(errs);
    if (r.value && !errs.day) saveWorkout.mutate({ kind, ...r.value, day: effWk === today ? null : effWk });
  }

  const latest = weights.data?.[0];
  const prev = weights.data?.[1];
  const workoutRule = rules.data?.find((r) => r.source === "workout");
  const stepRows = steps.data ?? [];
  const avgSteps = stepRows.length ? Math.round(stepRows.reduce((a, s) => a + s.steps, 0) / stepRows.length) : null;
  const maxSteps = Math.max(1, ...stepRows.map((s) => s.steps));

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Fitness" subtitle={`History shows the last ${HISTORY_DAYS} days.`} />

      <GlassCard title="Weight">
        {latest ? (
          <Text className="text-4xl font-bold text-white">
            {fmt(Number(latest.weight_kg), 2)} <Text className="text-lg text-white/50">kg</Text>
          </Text>
        ) : (
          <Text className="text-sm text-white/40">No weight logged yet.</Text>
        )}
        {latest && prev && <Text className="mb-2 text-xs text-white/40">{fmt(Number(latest.weight_kg) - Number(prev.weight_kg), 2)} kg since {prev.day}</Text>}
        <View className="mt-3">
          <Field label="Weight (kg)" value={wKg} onChangeText={setWKg} keyboardType="decimal-pad" placeholder="e.g. 78.4" error={wErr} />
          <Field label="Date (YYYY-MM-DD)" value={effW} onChangeText={setWDay} autoCapitalize="none" />
          <Button label="Save weight" onPress={submitWeight} disabled={saveWeight.isPending} />
          <Text className="mt-2 text-xs text-white/30">One entry per day; saving the same day again replaces it.</Text>
        </View>
        {(weights.data ?? []).slice(0, 5).map((w) => (
          <View key={w.id} className="mt-2 flex-row items-center justify-between">
            <Text className="text-xs text-white/60">{w.day}: {fmt(Number(w.weight_kg), 2)} kg</Text>
            <Pressable onPress={() => delWeight.mutate(w.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
          </View>
        ))}
      </GlassCard>

      <GlassCard title="Body measurements (cm)">
        {measures.data?.[0] ? (
          <Text className="mb-3 text-xs text-white/50">
            Latest ({measures.data[0].day}):{" "}
            {MEASURE_FIELDS.filter(([k]) => measures.data![0][`${k}_cm` as keyof (typeof measures.data)[0]] != null)
              .map(([k, l]) => `${l} ${measures.data![0][`${k}_cm` as keyof (typeof measures.data)[0]]}`)
              .join(" · ")}
          </Text>
        ) : (
          <Text className="mb-3 text-sm text-white/40">No measurements yet.</Text>
        )}
        {MEASURE_FIELDS.map(([key, label]) => (
          <Field key={key} label={label} value={mVals[key] ?? ""} onChangeText={(t) => setMVals({ ...mVals, [key]: t })} keyboardType="decimal-pad" />
        ))}
        <Field label="Date (YYYY-MM-DD)" value={effM} onChangeText={setMDay} autoCapitalize="none" error={mErr} />
        <Button label="Save measurements" onPress={submitMeasures} disabled={saveMeasures.isPending} />
        <Text className="mt-2 text-xs text-white/30">Leave a field empty to skip it. Saving a day replaces that day's set.</Text>
        {(measures.data ?? []).slice(0, 4).map((m) => (
          <View key={m.id} className="mt-2 flex-row items-center justify-between">
            <Text className="text-xs text-white/60">{m.day}</Text>
            <Pressable onPress={() => delMeasure.mutate(m.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
          </View>
        ))}
      </GlassCard>

      <GlassCard title="Log a workout">
        <Text className="mb-3 text-xs text-white/40">
          {workoutRule ? `+${workoutRule.amount} XP per workout of 10+ minutes logged for today, up to ${workoutRule.daily_cap} XP per 24 hours. Back-dated workouts are recorded without XP.` : ""}
        </Text>
        <View className="mb-3 flex-row flex-wrap gap-2">
          {WORKOUT_KINDS.map((k) => (
            <Pressable
              key={k}
              onPress={() => setKind(k)}
              accessibilityRole="radio"
              accessibilityState={{ selected: kind === k }}
              className={`rounded-full border px-3 py-1 ${kind === k ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}
            >
              <Text className="text-xs capitalize text-white">{k}</Text>
            </Pressable>
          ))}
        </View>
        <Field label="Name" value={title} onChangeText={setTitle} placeholder="e.g. Push day" error={wkErrors.title} />
        <Field label="Minutes" value={duration} onChangeText={setDuration} keyboardType="number-pad" error={wkErrors.duration} />
        <Field label="Notes (optional)" value={notes} onChangeText={setNotes} error={wkErrors.notes} />
        <Field label="Date (YYYY-MM-DD)" value={effWk} onChangeText={setWkDay} autoCapitalize="none" error={wkErrors.day} />
        <Button label="Log workout" onPress={submitWorkout} disabled={saveWorkout.isPending} />
        <View className="mt-4">
          {(workouts.data ?? []).slice(0, 15).map((w) => (
            <View key={w.id} className="mb-2 flex-row items-center rounded-xl border border-white/10 bg-black/20 px-3 py-2">
              <View className="flex-1">
                <Text className="text-white" numberOfLines={1}>{w.title}</Text>
                <Text className="text-xs capitalize text-white/40">{w.kind} · {w.duration_min} min · {w.day}</Text>
              </View>
              <Pressable onPress={() => delWorkout.mutate(w.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
            </View>
          ))}
          {workouts.data && workouts.data.length === 0 && <Text className="text-sm text-white/40">No workouts logged yet.</Text>}
        </View>
      </GlassCard>

      <GlassCard title="Activity: last 30 days of steps">
        {stepRows.length === 0 ? (
          <Text className="text-sm text-white/40">No steps logged yet. Log today's steps on the dashboard.</Text>
        ) : (
          <View>
            <Text className="mb-3 text-xs text-white/40">Average {avgSteps?.toLocaleString()} steps across {stepRows.length} logged days.</Text>
            <View className="h-24 flex-row items-end gap-px">
              {stepRows.map((s) => (
                <View key={s.day} className="flex-1 rounded-t bg-brand-500/70" style={{ height: `${(s.steps / maxSteps) * 100}%`, minHeight: 2 }} />
              ))}
            </View>
          </View>
        )}
      </GlassCard>
    </ScrollView>
  );
}
