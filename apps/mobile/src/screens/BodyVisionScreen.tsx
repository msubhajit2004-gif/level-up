import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { Image, Pressable, ScrollView, Text, View } from "react-native";
import {
  ACTIVITY_LABELS,
  ageFromBirthYear,
  archiveBodyGoal,
  bmi,
  bodyLevelInfo,
  daysBetween,
  deleteBodyPhoto,
  describeWeighInStatus,
  isValidISODate,
  measurementChanges,
  milestoneWeights,
  nearestOnOrBefore,
  planDate,
  projectFromTrend,
  saveBodyProfile,
  setBodyGoal,
  setCalorieGoal,
  suggestIntake,
  uploadBodyPhoto,
  validateBirthYear,
  validateCalorieGoal,
  validateHeightCm,
  validatePhoto,
  validateStepKg,
  validateTargetWeightKg,
  validateWeeklyLossKg,
  weightTrend,
  type ActivityLevel,
  type BodyPose,
  type Sex,
} from "@levelup/shared";
import { Button, Field, GlassCard, PageTitle, ProgressBar } from "../components/ui";
import {
  useAction,
  useActiveBodyGoal,
  useBodyGoalHistory,
  useBodyPhotos,
  useBodyRules,
  useDashboard,
  useMeasurements,
  useMilestones,
  useToday,
  useTrendPoints,
  useWeighInStatus,
  useWeightLogs,
} from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

const ESTIMATE_NOTE = "Estimates only, not a guarantee and not medical advice. Real results vary from person to person.";
const POSES: BodyPose[] = ["front", "side", "back"];
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString();
const kg = (n: number, d = 1) => Number(n).toLocaleString(undefined, { maximumFractionDigits: d });
const TONE: Record<string, string> = { good: "text-emerald-300", wait: "text-amber-300", todo: "text-sky-300", muted: "text-white/40" };

function Pills<T extends string>({ value, options, onChange, label }: { value: T | ""; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <View className="mb-3">
      <Text className="mb-1 text-xs text-white/60">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {options.map((o) => (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: value === o.value }}
            className={`rounded-full border px-3 py-1 ${value === o.value ? "border-brand-400 bg-brand-600/40" : "border-white/20"}`}
          >
            <Text className="text-xs text-white">{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function BodyVisionScreen({ userId }: { userId: string }) {
  const toast = useToastStore((s) => s.push);
  const { data: today } = useToday(userId);
  const dash = useDashboard(userId);
  const rules = useBodyRules();
  const goal = useActiveBodyGoal(userId);
  const history = useBodyGoalHistory(userId);
  const milestones = useMilestones(goal.data?.id);
  const status = useWeighInStatus(userId, !!goal.data);
  const trendPts = useTrendPoints(userId, today);
  const weights = useWeightLogs(userId, today);
  const measures = useMeasurements(userId, today);

  const profile = dash.data?.profile;
  const latestKg = dash.data?.latestWeight ? Number(dash.data.latestWeight.weight_kg) : null;

  const [height, setHeight] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [sex, setSex] = useState<Sex | "">("");
  const [activity, setActivity] = useState<ActivityLevel | "">("");
  const [aboutErr, setAboutErr] = useState<string | undefined>();
  const saveAbout = useAction(
    (v: { height_cm: number | null; sex: Sex | null; birth_year: number | null; activity_level: ActivityLevel | null }) => saveBodyProfile(supabase, userId, v),
    () => "Saved",
  );

  const [target, setTarget] = useState("");
  const [step, setStep] = useState("1");
  const [goalErr, setGoalErr] = useState<string | undefined>();
  const setGoal = useAction(({ t, s }: { t: number; s: number }) => setBodyGoal(supabase, t, s), () => {
    setTarget("");
    return "Goal set. Your start weight is your latest weigh-in";
  });
  const endGoal = useAction(() => archiveBodyGoal(supabase), () => ({ kind: "info" as const, message: "Goal archived" }));

  const [weekly, setWeekly] = useState("0.5");
  const applyIntake = useAction((kcal: number) => setCalorieGoal(supabase, userId, kcal), () => "Calorie goal updated");

  const [limit, setLimit] = useState(24);
  const [filter, setFilter] = useState<BodyPose | null>(null);
  const photos = useBodyPhotos(userId, limit, filter);
  const [pose, setPose] = useState<BodyPose>("front");
  const [photoDay, setPhotoDay] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const upload = useAction(
    (v: { data: ArrayBuffer; contentType: string; day: string; pose: BodyPose }) => uploadBodyPhoto(supabase, userId, v),
    () => "Photo saved privately",
  );
  const delPhoto = useAction((p: { id: string; storage_path: string }) => deleteBodyPhoto(supabase, p), () => ({ kind: "info" as const, message: "Photo deleted" }));

  if (!today || !rules.data) return <Text className="p-6 text-white/50">Loading…</Text>;
  const r = rules.data;
  const g = goal.data;
  const level = g ? bodyLevelInfo(g, g.unlocked) : null;
  const age = profile?.birth_year ? ageFromBirthYear(profile.birth_year, today) : null;
  const profileComplete = !!(profile?.height_cm && profile.sex && profile.birth_year && profile.activity_level);

  function submitAbout() {
    const h = height ? validateHeightCm(height) : { value: profile?.height_cm ?? null, error: null };
    const by = birthYear ? validateBirthYear(birthYear, Number(today!.slice(0, 4))) : { value: profile?.birth_year ?? null, error: null };
    const err = h.error ?? by.error ?? undefined;
    setAboutErr(err);
    if (!err) {
      saveAbout.mutate({
        height_cm: h.value,
        birth_year: by.value,
        sex: (sex || profile?.sex || null) as Sex | null,
        activity_level: (activity || profile?.activity_level || null) as ActivityLevel | null,
      });
    }
  }
  function submitGoal() {
    const t = validateTargetWeightKg(target);
    const s = validateStepKg(step, r.min_step_kg, r.max_step_kg);
    setGoalErr(t.error ?? s.error ?? undefined);
    if (t.value != null && s.value != null) setGoal.mutate({ t: t.value, s: s.value });
  }

  const trend = weightTrend(trendPts.data ?? [], today, { minPoints: r.min_weigh_ins_for_projection, minSpanDays: r.min_projection_span_days });
  const projection = g ? projectFromTrend(trend, g.target_weight_kg, today) : null;
  const NONE_TEXT: Record<string, string> = {
    no_trend: `Not enough data yet. A projection needs at least ${r.min_weigh_ins_for_projection} weigh-ins spread over ${r.min_projection_span_days}+ days.`,
    flat: "Your recent weight is flat, so no date can be projected.",
    wrong_direction: "Your recent trend is moving away from your target, so no date can be projected.",
    too_far: "At your current pace the target is more than 3 years away, so no date is shown.",
    reached: "Your recent weight is already at your target.",
  };

  const w = validateWeeklyLossKg(weekly);
  const calc =
    profileComplete && latestKg && profile && age != null
      ? suggestIntake({
          sex: profile.sex as Sex,
          age,
          heightCm: Number(profile.height_cm),
          weightKg: latestKg,
          activity: profile.activity_level as ActivityLevel,
          weeklyLossKg: w.value ?? 0,
          targetWeightKg: g && g.direction === "loss" ? g.target_weight_kg : null,
        })
      : null;

  const shown = photos.data?.photos ?? [];
  const chosen = picked.map((id) => shown.find((p) => p.id === id)).filter(Boolean) as typeof shown;
  const [before, after] = [...chosen].sort((a, b) => a.day.localeCompare(b.day));
  const wAt = (day: string) => nearestOnOrBefore(weights.data ?? [], day);
  const mAt = (day: string) => nearestOnOrBefore(measures.data ?? [], day);

  async function pickPhoto(fromCamera: boolean) {
    const day = photoDay || today!;
    if (!isValidISODate(day)) return toast("error", "Use the date format YYYY-MM-DD");
    try {
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return toast("error", "Camera permission is needed to take a photo");
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      const data = await (await fetch(asset.uri)).arrayBuffer();
      const contentType = asset.mimeType ?? "image/jpeg";
      const err = validatePhoto(contentType, data.byteLength);
      if (err) return toast("error", err);
      upload.mutate({ data, contentType, day, pose });
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not read that photo");
    }
  }

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Body Vision" subtitle="Photos, goals and BODY LEVEL. BODY LEVEL comes only from verified weight milestones and is separate from LIFE LEVEL." />

      <GlassCard title="BODY LEVEL">
        {level && g ? (
          <View>
            <View className="flex-row items-end justify-between">
              <Text className="text-5xl font-bold text-sky-300">{level.level}</Text>
              <Text className="text-right text-sm text-white/50">
                {g.direction === "loss" ? "Lose" : "Gain"} {kg(Math.abs(g.target_weight_kg - g.start_weight_kg), 2)} kg{"\n"}
                {kg(g.start_weight_kg, 2)} → {kg(g.target_weight_kg, 2)} kg
              </Text>
            </View>
            <View className="mt-3">
              <ProgressBar value={level.maxLevel > 1 ? level.unlocked / (level.maxLevel - 1) : 0} />
              <Text className="mt-1 text-xs text-white/40">
                {level.nextMilestoneKg != null ? `Next level at ${kg(level.nextMilestoneKg, 2)} kg, verified` : "Every milestone unlocked"}
              </Text>
            </View>
            <View className="mt-3"><Button variant="ghost" label="Archive this goal" onPress={() => endGoal.mutate()} /></View>
            <Text className="mt-2 text-xs text-white/30">Levels never go down once unlocked. A new goal starts again at level 1.</Text>
          </View>
        ) : (
          <View>
            <Text className="mb-3 text-sm text-white/50">
              Set a target weight. It starts from the weigh-in you logged in the last 3 days (log your weight first on the Fitness tab).{latestKg ? ` Latest: ${kg(latestKg, 2)} kg.` : ""}
            </Text>
            <Field label="Target (kg)" value={target} onChangeText={setTarget} keyboardType="decimal-pad" error={goalErr} />
            <Field label="Level every (kg)" value={step} onChangeText={setStep} keyboardType="decimal-pad" />
            <Button label="Set goal" onPress={submitGoal} disabled={setGoal.isPending} />
            {!profileComplete && <Text className="mt-2 text-xs text-yellow-200">Weight-loss goals need your height and birth year (see About you).</Text>}
          </View>
        )}
      </GlassCard>

      <GlassCard title="About you">
        <Field label="Height (cm)" value={height} onChangeText={setHeight} keyboardType="decimal-pad" placeholder={profile?.height_cm ? String(profile.height_cm) : "e.g. 175"} />
        <Field label="Birth year" value={birthYear} onChangeText={setBirthYear} keyboardType="number-pad" placeholder={profile?.birth_year ? String(profile.birth_year) : "e.g. 1995"} error={aboutErr} />
        <Pills label="Sex (for the calorie formula)" value={(sex || profile?.sex || "") as Sex | ""} onChange={setSex} options={[{ value: "female", label: "Female" }, { value: "male", label: "Male" }]} />
        <Pills label="Activity" value={(activity || profile?.activity_level || "") as ActivityLevel | ""} onChange={setActivity} options={(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((a) => ({ value: a, label: ACTIVITY_LABELS[a].split(" (")[0] }))} />
        <Button label="Save" onPress={submitAbout} disabled={saveAbout.isPending} />
        <Text className="mt-2 text-xs text-white/30">Used only for the calculator and weight-loss safety checks. Weight-loss goals are for adults.</Text>
      </GlassCard>

      {g && level && (
        <GlassCard title="Milestones and verification">
          <Text className="mb-3 text-xs text-white/50">
            A milestone unlocks when a weigh-in is verified: logged on the day it is for, with a body photo from the same day, then confirmed by another weigh-in recorded at least {r.confirm_days} days later. Back-dated entries never count. This is a self-reported record, not proof.
          </Text>
          {milestoneWeights(g).slice(0, 60).map((m) => {
            const done = (milestones.data ?? []).find((x) => x.k === m.k);
            return (
              <View key={m.k} className={`mb-1 flex-row justify-between rounded-lg border px-3 py-1 ${done ? "border-emerald-400/40" : "border-white/10"}`}>
                <Text className={done ? "text-emerald-200" : "text-white/50"}>Level {m.k + 1}: {kg(m.weightKg, 2)} kg</Text>
                <Text className="text-xs text-white/50">{done ? `unlocked ${fmtDate(done.unlocked_at)}` : "locked"}</Text>
              </View>
            );
          })}
          <Text className="mb-1 mt-4 text-xs font-semibold uppercase tracking-widest text-white/50">Recent weigh-ins for this goal</Text>
          {status.data?.length === 0 && <Text className="text-sm text-white/40">No weigh-ins since the goal started. Log one on the Fitness tab.</Text>}
          {(status.data ?? []).slice(0, 8).map((s) => {
            const d = describeWeighInStatus(s, r, fmtDate);
            return (
              <View key={s.weight_log_id} className="mb-1 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <View className="flex-row justify-between">
                  <Text className="text-white">{s.day}: {kg(s.weight_kg, 2)} kg</Text>
                  <Text className={`text-xs ${TONE[d.tone]}`}>{d.label}</Text>
                </View>
                <Text className="text-xs text-white/40">{d.hint}</Text>
              </View>
            );
          })}
          {history.data && history.data.length > 0 && (
            <Text className="mt-3 text-xs text-white/40">
              Previous goals: {history.data.map((h) => `${kg(h.start_weight_kg, 1)}→${kg(h.target_weight_kg, 1)} kg (level ${h.final_level ?? 1})`).join(", ")}
            </Text>
          )}
        </GlassCard>
      )}

      <GlassCard title="Projected date">
        {!g ? (
          <Text className="text-sm text-white/40">Set a goal to see projections.</Text>
        ) : (
          <View>
            {projection?.kind === "range" ? (
              <Text className="text-sm text-white">
                If your last {trend?.n} weigh-ins' trend ({kg(trend?.kgPerWeek ?? 0, 2)} kg per week) continued, you might reach {kg(g.target_weight_kg, 2)} kg around {fmtDate(projection.expected)}
                {projection.latest ? `, anywhere between ${fmtDate(projection.earliest)} and ${fmtDate(projection.latest)}` : `, as early as ${fmtDate(projection.earliest)} (it could take much longer)`}.
              </Text>
            ) : (
              <Text className="text-sm text-white/60">{NONE_TEXT[projection?.reason ?? "no_trend"]}</Text>
            )}
            <Text className="mt-2 text-xs text-white/40">{ESTIMATE_NOTE}</Text>
          </View>
        )}
      </GlassCard>

      <GlassCard title="Calorie deficit calculator">
        {!profileComplete ? (
          <Text className="text-sm text-white/50">Fill in About you (height, birth year, sex, activity) to use the calculator.</Text>
        ) : !latestKg ? (
          <Text className="text-sm text-white/50">Log your weight on the Fitness tab to use the calculator.</Text>
        ) : (
          <View>
            <Field label="Weekly loss you want (kg)" value={weekly} onChangeText={setWeekly} keyboardType="decimal-pad" error={w.error ?? undefined} />
            {calc && !calc.eligible && calc.reasons.map((x) => <Text key={x} className="mb-1 text-sm text-yellow-200">• {x}</Text>)}
            {calc?.eligible && (
              <View>
                <Text className="text-sm text-white">Maintenance (estimate): {calc.tdee.toLocaleString()} kcal/day · BMR {calc.bmr.toLocaleString()} · BMI {kg(bmi(latestKg, Number(profile!.height_cm)), 1)}</Text>
                <Text className="mt-1 text-lg font-semibold text-white">Suggested: {calc.intake.toLocaleString()} kcal/day (about {kg(calc.achievedWeeklyLossKg, 2)} kg/week)</Text>
                {calc.limits.map((l) => <Text key={l} className="text-xs text-yellow-200">{l}</Text>)}
                {g && g.direction === "loss" && calc.achievedWeeklyLossKg > 0 && planDate(latestKg, g.target_weight_kg, calc.achievedWeeklyLossKg, today) && (
                  <Text className="mt-1 text-xs text-white/50">At this steady pace you would reach {kg(g.target_weight_kg, 2)} kg around {fmtDate(planDate(latestKg, g.target_weight_kg, calc.achievedWeeklyLossKg, today)!)} (a plan, not a prediction).</Text>
                )}
                <View className="mt-3">
                  <Button variant="ghost" label="Use as my daily calorie goal" disabled={applyIntake.isPending} onPress={() => {
                    const v = validateCalorieGoal(String(calc.intake));
                    if (v.value != null) applyIntake.mutate(v.value);
                    else toast("error", v.error ?? "Invalid goal");
                  }} />
                </View>
              </View>
            )}
            <Text className="mt-3 text-xs text-white/40">{ESTIMATE_NOTE} Uses the Mifflin-St Jeor formula and about 7,700 kcal per kg. Never suggests less than your BMR or 1,200 (women) / 1,500 (men) kcal.</Text>
          </View>
        )}
      </GlassCard>

      <GlassCard title="Body photos">
        <Text className="mb-3 text-xs text-white/40">Stored privately for you, never analyzed. A photo verifies a weigh-in only if it is dated the same day and uploaded within {r.photo_window_hours} hours of logging that weigh-in.</Text>
        <Pills label="Pose" value={pose} onChange={setPose} options={POSES.map((p) => ({ value: p, label: p[0].toUpperCase() + p.slice(1) }))} />
        <Field label="Date (YYYY-MM-DD)" value={photoDay || today} onChangeText={setPhotoDay} autoCapitalize="none" />
        <View className="flex-row gap-2">
          <View className="flex-1"><Button label="Choose photo" onPress={() => pickPhoto(false)} disabled={upload.isPending} /></View>
          <View className="flex-1"><Button variant="ghost" label="Take photo" onPress={() => pickPhoto(true)} disabled={upload.isPending} /></View>
        </View>

        <View className="mt-4 flex-row gap-2">
          {[null, ...POSES].map((p) => (
            <Pressable key={p ?? "all"} onPress={() => { setFilter(p); setPicked([]); }} className={`rounded-full border px-3 py-1 ${filter === p ? "border-brand-400 bg-brand-600/30" : "border-white/20"}`}>
              <Text className="text-xs text-white">{p ? p[0].toUpperCase() + p.slice(1) : "All"}</Text>
            </Pressable>
          ))}
        </View>
        <Text className="mt-2 text-xs text-white/40">Tap two photos to compare. {photos.data ? `Showing ${shown.length} of ${photos.data.total}.` : ""}</Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          {shown.map((p) => {
            const on = picked.includes(p.id);
            return (
              <View key={p.id} className={`w-[48%] overflow-hidden rounded-xl border bg-black/20 ${on ? "border-brand-400" : "border-white/10"}`}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setPicked((cur) => (on ? cur.filter((x) => x !== p.id) : [...cur, p.id].slice(-2)))}>
                  {p.url ? <Image source={{ uri: p.url }} accessibilityLabel={`${p.pose} photo from ${p.day}`} className="h-40 w-full" resizeMode="cover" /> : <View className="h-40 items-center justify-center"><Text className="text-xs text-white/40">Unavailable</Text></View>}
                </Pressable>
                <View className="flex-row items-center justify-between px-2 py-1">
                  <Text className="text-[11px] text-white/50">{p.day} · {p.pose}</Text>
                  <Pressable hitSlop={8} onPress={() => { setPicked((c) => c.filter((x) => x !== p.id)); delPhoto.mutate(p); }}><Text className="text-[11px] text-white/50">Delete</Text></Pressable>
                </View>
              </View>
            );
          })}
        </View>
        {photos.data && shown.length < photos.data.total && <View className="mt-3"><Button variant="ghost" label="Load more" onPress={() => setLimit((l) => l + 24)} /></View>}
        {photos.data?.total === 0 && <Text className="mt-3 text-sm text-white/40">No photos yet.</Text>}
      </GlassCard>

      {before && after && (
        <GlassCard title="Before and after">
          <View className="flex-row gap-2">
            {[before, after].map((p, i) => (
              <View key={p.id} className="flex-1">
                {p.url && <Image source={{ uri: p.url }} accessibilityLabel={`${i === 0 ? "Before" : "After"}: ${p.pose} photo from ${p.day}`} className="h-64 w-full rounded-xl" resizeMode="cover" />}
                <Text className="mt-1 text-xs text-white/60">
                  {i === 0 ? "Before" : "After"}: {p.day}
                  {wAt(p.day) ? ` · ${kg(wAt(p.day)!.weight_kg, 2)} kg` : " · no weigh-in on or before this date"}
                </Text>
              </View>
            ))}
          </View>
          <Text className="mt-3 text-sm text-white">
            {daysBetween(before.day, after.day)} days apart
            {wAt(before.day) && wAt(after.day) ? ` · ${kg(Number(wAt(after.day)!.weight_kg) - Number(wAt(before.day)!.weight_kg), 2)} kg` : ""}
          </Text>
          {(() => {
            const ch = measurementChanges(mAt(before.day) ?? null, mAt(after.day) ?? null);
            return ch.length ? (
              <View className="mt-2">{ch.map((c) => <Text key={c.key} className="text-xs text-white/60">{c.key.replace("_cm", "")}: {c.before} → {c.after} cm ({c.change > 0 ? "+" : ""}{c.change})</Text>)}</View>
            ) : (
              <Text className="mt-2 text-xs text-white/40">No measurements logged on both dates to compare.</Text>
            );
          })()}
        </GlassCard>
      )}
    </ScrollView>
  );
}
