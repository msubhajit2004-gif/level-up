import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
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
import { Button, CheckRow, Field, GlassCard, PageTitle, Pills, ProgressBar } from "../components/ui";
import { useAction, useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";

/** "2026-03-01 23:30" (device time) to a Date; null when it does not parse. */
function parseLocal(text: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1 ? null : d;
}

export function LifestyleScreen({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);

  const sleep = useQuery({ queryKey: ["sleep", userId], queryFn: () => fetchSleep(supabase, userId) });
  const [bed, setBed] = useState("");
  const [wake, setWake] = useState("");
  const [quality, setQuality] = useState<number | "">("");
  const [sleepErr, setSleepErr] = useState<string | undefined>();
  const saveSleep = useAction((v: { bed: string; wake: string; q: number | null }) => logSleep(supabase, v.bed, v.wake, v.q), () => { setBed(""); setWake(""); return "Sleep saved"; });
  const removeSleep = useAction((id: string) => deleteSleep(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  const waterToday = useQuery({ queryKey: ["waterDay", userId, today], queryFn: () => fetchWaterDay(supabase, userId, today!), enabled: !!today });
  const waterWeek = useQuery({ queryKey: ["waterWeek", userId], queryFn: () => fetchWaterByDay(supabase, 7) });
  const goalQ = useQuery({ queryKey: ["waterGoal", userId], queryFn: () => fetchWaterGoal(supabase, userId) });
  const [ml, setMl] = useState("");
  const [goalIn, setGoalIn] = useState("");
  const [waterErr, setWaterErr] = useState<string | undefined>();
  const drink = useAction((amount: number) => addWater(supabase, userId, today!, amount), (_r, amount) => `+${amount} ml`);
  const undoDrink = useAction((id: string) => deleteWater(supabase, id), () => ({ kind: "info" as const, message: "Entry removed" }));
  const saveGoal = useAction((v: number) => setWaterGoal(supabase, userId, v), () => { setGoalIn(""); return "Water goal saved"; });

  const routines = useQuery({ queryKey: ["routines", userId, today], queryFn: () => fetchRoutines(supabase, userId, today!), enabled: !!today });
  const [rName, setRName] = useState("");
  const [rPeriod, setRPeriod] = useState<"morning" | "evening" | "custom">("morning");
  const [rErr, setRErr] = useState<string | undefined>();
  const [stepText, setStepText] = useState<Record<string, string>>({});
  const addRoutine = useAction((v: { name: string; period: "morning" | "evening" | "custom" }) => createRoutine(supabase, userId, v.name, v.period), () => { setRName(""); return "Routine added"; });
  const removeRoutine = useAction((id: string) => deleteRoutine(supabase, id), () => ({ kind: "info" as const, message: "Routine deleted" }));
  const addStep = useAction((v: { routineId: string; title: string; position: number }) => addRoutineStep(supabase, userId, v.routineId, v.title, v.position), (_r, v) => { setStepText((p) => ({ ...p, [v.routineId]: "" })); return "Step added"; });
  const removeStep = useAction((id: string) => deleteRoutineStep(supabase, id), () => undefined);
  const check = useAction((v: { stepId: string; checked: boolean }) => setStepChecked(supabase, userId, v.stepId, today!, v.checked), () => undefined);

  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;

  function submitSleep() {
    const b = parseLocal(bed);
    const w = parseLocal(wake);
    let err: string | undefined;
    if (!b || !w) err = "Use the format YYYY-MM-DD HH:MM for both times";
    else if (w <= b) err = "Wake-up time must be after bedtime";
    else if (w.getTime() - b.getTime() < 15 * 60_000 || w.getTime() - b.getTime() > 20 * 3_600_000) err = "Sleep must be between 15 minutes and 20 hours";
    else if (w.getTime() > Date.now() + 10 * 60_000) err = "Wake-up time cannot be in the future";
    else if (w.getTime() < Date.now() - 30 * 86_400_000) err = "Sleep can only be logged for the last 30 days";
    setSleepErr(err);
    if (!err && b && w) saveSleep.mutate({ bed: b.toISOString(), wake: w.toISOString(), q: quality === "" ? null : quality });
  }

  const nights = sleep.data ?? [];
  const stats = sleepStats(nights.slice(0, 7));
  const total = (waterToday.data ?? []).reduce((a, w) => a + w.ml, 0);
  const goal = goalQ.data ?? null;
  const maxWeek = Math.max(1, goal ?? 0, ...(waterWeek.data ?? []).map((d) => d.ml));

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Lifestyle" subtitle="Sleep, water and daily routines. These are self-reported and do not earn XP." />

      <GlassCard title="Sleep">
        {stats.nights > 0 ? (
          <Text className="mb-3 text-sm text-white/60">
            Last {stats.nights} nights: average {formatDuration(stats.avgMinutes)}{stats.avgQuality != null ? `, quality ${stats.avgQuality}/5` : ""}{stats.bedtimeSpreadMin != null ? `, bedtime varies by about ${stats.bedtimeSpreadMin} min` : ""}.
          </Text>
        ) : (
          <Text className="mb-3 text-sm text-white/40">No sleep logged yet.</Text>
        )}
        <Field label="Went to bed (YYYY-MM-DD HH:MM)" value={bed} onChangeText={setBed} autoCapitalize="none" placeholder="2026-03-01 23:30" />
        <Field label="Woke up (YYYY-MM-DD HH:MM)" value={wake} onChangeText={setWake} autoCapitalize="none" placeholder="2026-03-02 07:15" error={sleepErr} />
        <Pills label="Quality (optional)" value={quality} options={[1, 2, 3, 4, 5].map((n) => ({ value: n as number, label: String(n) }))} onChange={(n) => setQuality(quality === n ? "" : n)} />
        <Button label="Save sleep" onPress={submitSleep} disabled={saveSleep.isPending} />
        <Text className="mt-2 text-xs text-white/30">The night is filed under the day you woke up. One entry per day; saving again replaces it.</Text>
        {nights.slice(0, 7).map((n) => (
          <View key={n.id} className="mt-2 flex-row justify-between">
            <Text className="text-xs text-white/60">{n.day}: {formatDuration(n.duration_min)}{n.quality ? ` · quality ${n.quality}` : ""}</Text>
            <Pressable onPress={() => removeSleep.mutate(n.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
          </View>
        ))}
      </GlassCard>

      <GlassCard title="Water">
        <View className="flex-row items-end justify-between">
          <Text className="text-4xl font-bold text-white">{total.toLocaleString()} <Text className="text-lg text-white/50">ml</Text></Text>
          {goal && <Text className="text-sm text-white/50">goal {goal.toLocaleString()}</Text>}
        </View>
        {goal ? <View className="mt-2"><ProgressBar value={waterProgress(total, goal)} /></View> : <Text className="mt-1 text-xs text-white/40">Set a daily goal below to track progress.</Text>}
        <View className="mt-3 flex-row flex-wrap gap-2">
          {WATER_QUICK_ADD_ML.map((a) => (
            <Pressable key={a} disabled={drink.isPending} onPress={() => drink.mutate(a)} className="rounded-xl border border-white/20 px-3 py-2"><Text className="text-white">+{a} ml</Text></Pressable>
          ))}
        </View>
        <View className="mt-3">
          <Field label="Custom amount (ml)" value={ml} onChangeText={setMl} keyboardType="number-pad" error={waterErr} />
          <Button label="Add" onPress={() => { const v = validateWaterMl(ml); setWaterErr(v.error ?? undefined); if (v.value != null) { drink.mutate(v.value); setMl(""); } }} />
        </View>
        <View className="mt-3">
          <Field label={goal ? `Daily goal (now ${goal} ml)` : "Daily goal (ml)"} value={goalIn} onChangeText={setGoalIn} keyboardType="number-pad" />
          <Button variant="ghost" label="Set goal" onPress={() => { const v = validateWaterGoalMl(goalIn); setWaterErr(v.error ?? undefined); if (v.value != null) saveGoal.mutate(v.value); }} />
        </View>
        <View className="mt-4 h-14 flex-row items-end gap-1">
          {(waterWeek.data ?? []).map((d) => <View key={d.day} className="flex-1 rounded-t bg-sky-400/60" style={{ height: `${(d.ml / maxWeek) * 100}%`, minHeight: 3 }} />)}
        </View>
        {(waterToday.data ?? []).slice(0, 5).map((w) => (
          <View key={w.id} className="mt-1 flex-row justify-between">
            <Text className="text-xs text-white/50">{w.ml} ml</Text>
            <Pressable onPress={() => undoDrink.mutate(w.id)} hitSlop={8}><Text className="text-xs text-white/40">Undo</Text></Pressable>
          </View>
        ))}
      </GlassCard>

      <GlassCard title="Daily routines">
        <Field label="New routine" value={rName} onChangeText={setRName} placeholder="e.g. Morning routine" error={rErr} />
        <Pills value={rPeriod} options={[{ value: "morning", label: "Morning" }, { value: "evening", label: "Evening" }, { value: "custom", label: "Any time" }] as { value: "morning" | "evening" | "custom"; label: string }[]} onChange={setRPeriod} />
        <Button label="Add routine" onPress={() => { const e = validateRequiredText("Name", rName, 60); setRErr(e ?? undefined); if (!e) addRoutine.mutate({ name: rName, period: rPeriod }); }} />
        {routines.data?.routines.length === 0 && <Text className="mt-3 text-sm text-white/40">No routines yet. Up to 10, with up to 20 steps each.</Text>}
        {(routines.data?.routines ?? []).map((r) => {
          const done = r.steps.filter((s) => routines.data!.checked.has(s.id)).length;
          return (
            <View key={r.id} className="mt-4 rounded-xl border border-white/10 bg-black/20 p-3">
              <View className="mb-2 flex-row items-center justify-between">
                <Text className="font-semibold text-white">{r.name} <Text className="text-xs font-normal text-white/40">· {r.period}</Text></Text>
                <Pressable onPress={() => removeRoutine.mutate(r.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
              </View>
              {r.steps.length > 0 && <View className="mb-2"><ProgressBar value={done / r.steps.length} /><Text className="mt-1 text-[11px] text-white/40">{done} of {r.steps.length} today</Text></View>}
              {r.steps.map((s) => <CheckRow key={s.id} checked={routines.data!.checked.has(s.id)} label={s.title} onToggle={() => check.mutate({ stepId: s.id, checked: !routines.data!.checked.has(s.id) })} onRemove={() => removeStep.mutate(s.id)} />)}
              <View className="mt-2">
                <Field label="Add a step" value={stepText[r.id] ?? ""} onChangeText={(t) => setStepText({ ...stepText, [r.id]: t })} />
                <Button variant="ghost" label="Add step" onPress={() => { const t = stepText[r.id] ?? ""; if (!validateRequiredText("Step", t, 80)) addStep.mutate({ routineId: r.id, title: t, position: r.steps.length }); }} />
              </View>
            </View>
          );
        })}
      </GlassCard>
    </ScrollView>
  );
}
