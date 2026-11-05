"use client";

import { useState, type FormEvent } from "react";
import {
  ACTIVITY_LABELS,
  addDays,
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
import { Card, Empty, MiniStat, PageTitle, ProgressBar } from "@/components/ui";
import { LineChart } from "@/components/charts";
import { fmtDay, fmtDelta, fmtNum, fmtStamp } from "@/lib/format";
import {
  useAction,
  useActiveBodyGoal,
  useBodyGoalHistory,
  useBodyPhotos,
  useBodyRules,
  useDashboard,
  useMeasurements,
  useMilestones,
  useSupabase,
  useToday,
  useTrendPoints,
  useWeighInStatus,
  useWeightLogs,
} from "@/lib/hooks";

const ESTIMATE_NOTE = "Estimates only, not a guarantee and not medical advice. Real results vary from person to person.";
const POSES: BodyPose[] = ["front", "side", "back"];
const MEASURE_SITES = [
  ["waist", "Waist"],
  ["chest", "Chest"],
  ["hips", "Hips"],
  ["arm", "Arm"],
  ["thigh", "Thigh"],
  ["neck", "Neck"],
] as const;
const fmtDate = (iso: string) => fmtStamp(iso);
const kg = (n: number, d = 1) => fmtNum(Number(n), d);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const TONE: Record<string, string> = {
  good: "text-emerald-300",
  wait: "text-amber-300",
  todo: "text-sky-300",
  muted: "text-white/65",
};

export function BodyVisionView({ userId }: { userId: string }) {
  const supabase = useSupabase();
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

  // ---- About you
  const [height, setHeight] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [sex, setSex] = useState<Sex | "">("");
  const [activity, setActivity] = useState<ActivityLevel | "">("");
  const [aboutErr, setAboutErr] = useState<string | null>(null);
  const saveAbout = useAction(
    (v: { height_cm: number | null; sex: Sex | null; birth_year: number | null; activity_level: ActivityLevel | null }) =>
      saveBodyProfile(supabase, userId, v),
    () => "Saved",
  );

  // ---- goal
  const [target, setTarget] = useState("");
  const [step, setStep] = useState("1");
  const [goalErr, setGoalErr] = useState<string | null>(null);
  const setGoal = useAction(({ t, s }: { t: number; s: number }) => setBodyGoal(supabase, t, s), () => {
    setTarget("");
    return "Goal set. Your start weight is your latest weigh-in";
  });
  const endGoal = useAction(() => archiveBodyGoal(supabase), () => ({ kind: "info" as const, message: "Goal archived" }));

  // ---- calculator
  const [weekly, setWeekly] = useState("0.5");
  const [calcErr, setCalcErr] = useState<string | null>(null);
  const applyIntake = useAction((kcal: number) => setCalorieGoal(supabase, userId, kcal), () => "Calorie goal updated");

  // ---- photos
  const [limit, setLimit] = useState(24);
  const [filter, setFilter] = useState<BodyPose | null>(null);
  const photos = useBodyPhotos(userId, limit, filter);
  const [pose, setPose] = useState<BodyPose>("front");
  const [photoDay, setPhotoDay] = useState("");
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const upload = useAction(
    (v: { file: File; day: string; pose: BodyPose }) => uploadBodyPhoto(supabase, userId, { day: v.day, pose: v.pose, data: v.file, contentType: v.file.type }),
    () => {
      setFileKey((k) => k + 1);
      return "Photo saved privately";
    },
  );
  const delPhoto = useAction((p: { id: string; storage_path: string }) => deleteBodyPhoto(supabase, p), () => {
    return { kind: "info" as const, message: "Photo deleted" };
  });

  if (!today || !rules.data) return <p className="text-white/65">Loading…</p>;
  const r = rules.data;
  const g = goal.data;
  const level = g ? bodyLevelInfo(g, g.unlocked) : null;
  const age = profile?.birth_year ? ageFromBirthYear(profile.birth_year, today) : null;
  const profileComplete = !!(profile?.height_cm && profile.sex && profile.birth_year && profile.activity_level);

  function submitAbout(e: FormEvent) {
    e.preventDefault();
    const h = height ? validateHeightCm(height) : { value: profile?.height_cm ?? null, error: null };
    const by = birthYear ? validateBirthYear(birthYear, Number(today!.slice(0, 4))) : { value: profile?.birth_year ?? null, error: null };
    const err = h.error ?? by.error;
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
  function submitGoal(e: FormEvent) {
    e.preventDefault();
    const t = validateTargetWeightKg(target);
    const s = validateStepKg(step, r.min_step_kg, r.max_step_kg);
    setGoalErr(t.error ?? s.error);
    if (t.value != null && s.value != null) setGoal.mutate({ t: t.value, s: s.value });
  }

  // ---- projections
  const trend = weightTrend(trendPts.data ?? [], today, { minPoints: r.min_weigh_ins_for_projection, minSpanDays: r.min_projection_span_days });
  const projection = g ? projectFromTrend(trend, g.target_weight_kg, today) : null;
  const NONE_TEXT: Record<string, string> = {
    no_trend: `Not enough data yet. A projection needs at least ${r.min_weigh_ins_for_projection} weigh-ins spread over ${r.min_projection_span_days}+ days.`,
    flat: "Your recent weight is flat, so no date can be projected.",
    wrong_direction: "Your recent trend is moving away from your target, so no date can be projected.",
    too_far: "At your current pace the target is more than 3 years away, so no date is shown.",
    reached: "Your recent weight is already at your target.",
  };

  // ---- calculator result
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

  // ---- photos, timeline and comparison
  const shown = photos.data?.photos ?? [];
  const chosen = picked.map((id) => shown.find((p) => p.id === id)).filter(Boolean) as typeof shown;
  const [before, after] = [...chosen].sort((a, b) => a.day.localeCompare(b.day));
  const wAt = (day: string) => nearestOnOrBefore(weights.data ?? [], day);
  const mAt = (day: string) => nearestOnOrBefore(measures.data ?? [], day);
  const byDay = new Map<string, typeof shown>();
  for (const p of shown) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
  const timelineDays = [...byDay.keys()].sort(); // oldest to newest, left to right
  const sortedShown = [...shown].sort((a, b) => a.day.localeCompare(b.day));
  const canQuickCompare = sortedShown.length >= 2 && sortedShown[0].day !== sortedShown[sortedShown.length - 1].day;

  // ---- charts
  const weightPoints = [...(weights.data ?? [])].reverse().slice(-60).map((x) => ({ label: x.day, value: Number(x.weight_kg) }));
  const measureList = measures.data ?? [];
  const siteVal = (row: (typeof measureList)[number] | undefined, k: string) => {
    const v = row ? (row as unknown as Record<string, unknown>)[`${k}_cm`] : null;
    return v == null ? null : Number(v);
  };
  const siteSeries = (k: string) =>
    [...measureList].reverse().flatMap((m) => {
      const v = siteVal(m, k);
      return v == null ? [] : [{ label: m.day, value: v }];
    });
  const goodDirection = (delta: number) => (g ? (g.direction === "loss" ? delta < 0 : delta > 0) : null);

  function onFile(file: File | undefined) {
    if (!file) return;
    const day = photoDay || today!;
    const err = validatePhoto(file.type, file.size) ?? (isValidISODate(day) ? null : "Pick a valid date");
    setPhotoErr(err);
    if (err) setFileKey((k) => k + 1);
    else upload.mutate({ file, day, pose });
  }

  const togglePick = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-2)));

  return (
    <>
      <PageTitle title="Body Vision" subtitle="Photos, goals and BODY LEVEL." />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="BODY LEVEL">
          {level && g ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <p className="num text-5xl font-bold leading-none text-sky-300">{level.level}</p>
                <p className="num text-right text-sm text-white/75">
                  {g.direction === "loss" ? "Lose" : "Gain"} {kg(Math.abs(g.target_weight_kg - g.start_weight_kg), 1)} kg
                  <br />
                  {kg(g.start_weight_kg, 1)} → {kg(g.target_weight_kg, 1)} kg
                </p>
              </div>
              <div className="mt-4">
                <ProgressBar tone="sky" value={level.maxLevel > 1 ? level.unlocked / (level.maxLevel - 1) : 0} label="Progress through body levels" />
                <p className="num mt-2 text-xs text-white/65">
                  Level {level.level} of {level.maxLevel} ·{" "}
                  {level.nextMilestoneKg != null ? `next level at ${kg(level.nextMilestoneKg, 1)} kg, verified` : "every milestone unlocked"}
                </p>
              </div>
              {latestKg != null && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <MiniStat label="Now" value={`${kg(latestKg, 1)} kg`} />
                  <MiniStat label="Change" value={fmtDelta(latestKg - g.start_weight_kg, "kg")} />
                  <MiniStat label="To target" value={`${kg(Math.abs(latestKg - g.target_weight_kg), 1)} kg`} />
                </div>
              )}
              <button className="btn-ghost mt-4" onClick={() => endGoal.mutate()}>Archive this goal</button>
              <p className="mt-2 text-xs text-white/60">Levels never go down once unlocked. A new goal starts again at level 1.</p>
            </>
          ) : (
            <form onSubmit={submitGoal} noValidate className="space-y-2">
              <p className="text-sm text-white/70">
                Set a target weight. It starts from the weigh-in you logged in the last 3 days (log your weight first on the Fitness page).
                {latestKg ? ` Latest: ${kg(latestKg, 1)} kg.` : ""}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="label">
                  Target (kg)
                  <input className="input mt-1" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
                </label>
                <label className="label">
                  Level every (kg)
                  <input className="input mt-1" inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} />
                </label>
              </div>
              {goalErr && <p className="text-xs text-red-300">{goalErr}</p>}
              <button className="btn w-full" disabled={setGoal.isPending}>Set goal</button>
              {!profileComplete && <p className="text-xs text-yellow-200">Weight-loss goals need your height and birth year (see About you).</p>}
            </form>
          )}
        </Card>

        <Card title="Weight progress">
          <LineChart
            points={weightPoints}
            unit="kg"
            height={190}
            target={g ? Number(g.target_weight_kg) : null}
            targetLabel={g ? `Goal ${kg(g.target_weight_kg, 1)}` : undefined}
          />
        </Card>

        <Card title="Before and after" className="lg:col-span-2">
          {before && after ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                {[before, after].map((p, i) => (
                  <figure key={p.id} className="min-w-0">
                    {p.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.url} alt={`${i === 0 ? "Before" : "After"}: ${p.pose} photo from ${p.day}`} className="aspect-[3/4] max-h-[26rem] w-full rounded-xl border border-white/10 bg-black/30 object-cover" />
                    ) : (
                      <div className="flex aspect-[3/4] max-h-[26rem] items-center justify-center rounded-xl border border-white/10 text-xs text-white/65">Unavailable</div>
                    )}
                    <figcaption className="mt-2">
                      <span className={`chip ${i === 0 ? "" : "!border-brand-400/40 !bg-brand-500/15 !text-brand-200"}`}>{i === 0 ? "Before" : "After"}</span>
                      <p className="num mt-1 text-sm font-medium">{fmtDay(p.day, true)}</p>
                      <p className="num text-xs text-white/65">{wAt(p.day) ? `${kg(wAt(p.day)!.weight_kg, 1)} kg` : "no weigh-in on or before this date"} · {p.pose}</p>
                    </figcaption>
                  </figure>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <MiniStat label="Time apart" value={`${daysBetween(before.day, after.day)} days`} />
                {wAt(before.day) && wAt(after.day) && (() => {
                  const d = Number(wAt(after.day)!.weight_kg) - Number(wAt(before.day)!.weight_kg);
                  const good = goodDirection(d);
                  return (
                    <MiniStat label="Weight change" value={<span className={good == null || d === 0 ? "" : good ? "text-emerald-300" : "text-amber-300"}>{fmtDelta(d, "kg", 1)}</span>} />
                  );
                })()}
              </div>
              {(() => {
                const ch = measurementChanges(mAt(before.day) ?? null, mAt(after.day) ?? null);
                return ch.length ? (
                  <div className="mt-3 overflow-hidden rounded-xl border border-white/10">
                    <table className="w-full text-sm">
                      <caption className="sr-only">Measurement changes between the two photos</caption>
                      <thead className="bg-white/[0.04] text-left text-[11px] uppercase tracking-wider text-white/65">
                        <tr>
                          <th scope="col" className="px-3 py-1.5 font-semibold">Site</th>
                          <th scope="col" className="px-3 py-1.5 font-semibold">Before → after</th>
                          <th scope="col" className="px-3 py-1.5 text-right font-semibold">Change</th>
                        </tr>
                      </thead>
                      <tbody className="num divide-y divide-white/10">
                        {ch.map((c) => (
                          <tr key={c.key}>
                            <td className="px-3 py-1.5 capitalize">{c.key.replace("_cm", "")}</td>
                            <td className="px-3 py-1.5 text-white/80">{c.before} → {c.after} cm</td>
                            <td className={`px-3 py-1.5 text-right font-medium ${c.change === 0 ? "text-white/65" : c.change < 0 ? "text-emerald-300" : "text-amber-300"}`}>{c.change > 0 ? "+" : ""}{c.change}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-white/65">No measurements logged on both dates to compare.</p>
                );
              })()}
              <button className="btn-ghost mt-3" onClick={() => setPicked([])}>Clear selection</button>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-sm text-white/70">
                Pick two photos in the timeline below to compare them side by side with the weight and measurement change between them.
                {picked.length === 1 ? " One selected, pick one more." : ""}
              </p>
              <button
                className="btn"
                disabled={!canQuickCompare}
                onClick={() => setPicked([sortedShown[0].id, sortedShown[sortedShown.length - 1].id])}
              >
                Compare first and latest
              </button>
            </div>
          )}
        </Card>

        <Card title="Body photos" className="lg:col-span-2">
          <p className="mb-3 text-xs text-white/65">Stored privately for you, never analyzed. A photo verifies a weigh-in only if it is dated the same day and uploaded within {r.photo_window_hours} hours of logging that weigh-in.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[10rem_11rem_minmax(0,1fr)]">
            <label className="label">
              Pose
              <select className="input mt-1" value={pose} onChange={(e) => setPose(e.target.value as BodyPose)}>
                {POSES.map((p) => <option key={p} value={p}>{cap(p)}</option>)}
              </select>
            </label>
            <label className="label">
              Date
              <input type="date" className="input mt-1" value={photoDay || today} max={addDays(today, 1)} onChange={(e) => setPhotoDay(e.target.value)} />
            </label>
            <label className="label sm:col-span-2 lg:col-span-1">
              Photo
              <input
                key={fileKey}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic"
                className="input mt-1 cursor-pointer !p-1.5 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-brand-500"
                disabled={upload.isPending}
                onChange={(e) => onFile(e.target.files?.[0])}
              />
            </label>
          </div>
          {upload.isPending && <p className="mt-2 text-xs text-white/65">Uploading…</p>}
          {photoErr && <p className="mt-1 text-xs text-red-300">{photoErr}</p>}

          <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by pose">
            {[null, ...POSES].map((p) => (
              <button
                key={p ?? "all"}
                aria-pressed={filter === p}
                onClick={() => {
                  setFilter(p);
                  setPicked([]);
                }}
                className={`min-h-10 rounded-full border px-4 text-xs font-medium transition ${filter === p ? "border-neon-400/60 bg-neon-400/10 text-neon-200" : "border-white/20 text-white/75 hover:bg-white/10"}`}
              >
                {p ? cap(p) : "All"}
              </button>
            ))}
            <span className="num ml-auto text-xs text-white/65">{photos.data ? `Showing ${shown.length} of ${photos.data.total}` : ""}</span>
          </div>

          {shown.length > 0 && (
            <>
              <p className="mt-3 text-xs text-white/65">Oldest to newest. Select two photos to compare.</p>
              <div className="relative mt-2">
                <div className="flex snap-x gap-3 overflow-x-auto pb-3" tabIndex={0} aria-label="Photo timeline">
                  {timelineDays.map((d) => {
                    const wl = wAt(d);
                    return (
                      <div key={d} className="w-40 shrink-0 snap-start sm:w-44">
                        <div className="mb-2 flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand-400" />
                          <div className="min-w-0">
                            <p className="num truncate text-xs font-semibold">{fmtDay(d, true)}</p>
                            <p className="num text-[11px] text-white/65">{wl ? `${kg(wl.weight_kg, 1)} kg` : "no weigh-in"}</p>
                          </div>
                        </div>
                        <div className="space-y-2 border-l border-white/10 pl-2">
                          {byDay.get(d)!.map((p) => {
                            const on = picked.includes(p.id);
                            return (
                              <figure key={p.id} className={`overflow-hidden rounded-xl border bg-black/20 transition ${on ? "border-brand-400 ring-2 ring-brand-400/50" : "border-white/10"}`}>
                                <button type="button" className="relative block w-full" aria-pressed={on} onClick={() => togglePick(p.id)}>
                                  {p.url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={p.url} alt={`${p.pose} photo from ${p.day}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                                  ) : (
                                    <div className="flex aspect-[3/4] items-center justify-center text-xs text-white/65">Unavailable</div>
                                  )}
                                  {on && <span className="absolute right-1.5 top-1.5 rounded-full bg-brand-500 px-2 py-0.5 text-[11px] font-semibold">Selected</span>}
                                </button>
                                <figcaption className="flex items-center justify-between gap-1 px-2 py-0.5 text-xs text-white/75">
                                  <span className="capitalize">{p.pose}</span>
                                  <button
                                    className="btn-text"
                                    onClick={() => {
                                      setPicked((c) => c.filter((x) => x !== p.id));
                                      delPhoto.mutate(p);
                                    }}
                                  >
                                    Delete
                                  </button>
                                </figcaption>
                              </figure>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
          {photos.data && shown.length < photos.data.total && (
            <button className="btn-ghost mt-2" onClick={() => setLimit((l) => l + 24)}>Load more</button>
          )}
          {photos.data?.total === 0 && <div className="mt-3"><Empty>No photos yet.</Empty></div>}
        </Card>

        <Card title="Measurement trends" className="lg:col-span-2">
          {measureList.length === 0 ? (
            <Empty>No measurements yet. Log them on the Fitness page to see trends here.</Empty>
          ) : (
            <>
              <p className="mb-3 text-xs text-white/65">
                Latest {fmtDay(measureList[0].day, true)}
                {measureList.length > 1 && ` · change since ${fmtDay(measureList[measureList.length - 1].day)}`} · {measureList.length} entries
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {MEASURE_SITES.map(([k, label]) => {
                  const v = siteVal(measureList[0], k);
                  if (v == null) return null;
                  const series = siteSeries(k);
                  const change = series.length > 1 ? v - series[0].value : null;
                  return (
                    <div key={k} className="min-w-0 rounded-xl border border-white/10 bg-black/20 p-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/65">{label}</p>
                        <p className={`num text-xs font-medium ${change == null || change === 0 ? "text-white/65" : change < 0 ? "text-emerald-300" : "text-amber-300"}`}>
                          {change == null ? "first entry" : fmtDelta(change, "cm")}
                        </p>
                      </div>
                      <p className="num text-2xl font-semibold leading-tight">{kg(v, 1)} <span className="text-sm font-medium text-white/65">cm</span></p>
                      <div className="mt-2">
                        <LineChart points={series} unit="cm" height={64} compact />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>

        {g && level && (
          <Card title="Milestones and verification" className="lg:col-span-2">
            <p className="mb-3 text-xs text-white/65">
              A milestone unlocks when a weigh-in is <strong>verified</strong>: logged on the day it is for, with a body photo from the same day, then
              confirmed by another weigh-in recorded at least {r.confirm_days} days later. Back-dated entries never count. This is a self-reported
              record, not proof.
            </p>
            <ul className="mb-4 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {milestoneWeights(g).slice(0, 60).map((m) => {
                const done = (milestones.data ?? []).find((x) => x.k === m.k);
                return (
                  <li key={m.k} className={`num flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm ${done ? "border-emerald-400/40 bg-emerald-400/[0.06] text-emerald-200" : "border-white/10 text-white/70"}`}>
                    <span>Level {m.k + 1}: {kg(m.weightKg, 1)} kg</span>
                    <span className="text-xs">{done ? `unlocked ${fmtDate(done.unlocked_at)}` : "locked"}</span>
                  </li>
                );
              })}
            </ul>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/65">Recent weigh-ins for this goal</h3>
            {status.data?.length === 0 && <p className="text-sm text-white/65">No weigh-ins since the goal started. Log one on the Fitness page.</p>}
            <ul className="space-y-1.5">
              {(status.data ?? []).slice(0, 8).map((s) => {
                const d = describeWeighInStatus(s, r, fmtDate);
                return (
                  <li key={s.weight_log_id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm">
                    <p className="num flex flex-wrap justify-between gap-x-3">
                      <span>{fmtDay(s.day, true)}: {kg(s.weight_kg, 1)} kg</span>
                      <span className={`text-xs font-medium ${TONE[d.tone]}`}>{d.label}</span>
                    </p>
                    <p className="text-xs text-white/65">{d.hint}</p>
                  </li>
                );
              })}
            </ul>
            {history.data && history.data.length > 0 && (
              <p className="mt-3 text-xs text-white/65">
                Previous goals: {history.data.map((h) => `${kg(h.start_weight_kg, 1)}→${kg(h.target_weight_kg, 1)} kg (level ${h.final_level ?? 1})`).join(", ")}
              </p>
            )}
          </Card>
        )}

        <Card title="Projected date">
          {!g ? (
            <p className="text-sm text-white/65">Set a goal to see projections.</p>
          ) : (
            <>
              {projection?.kind === "range" ? (
                <p className="text-sm leading-relaxed">
                  If your last {trend?.n} weigh-ins&apos; trend ({kg(trend?.kgPerWeek ?? 0, 2)} kg per week) continued, you might reach {kg(g.target_weight_kg, 1)} kg
                  around <strong>{fmtDate(projection.expected)}</strong>
                  {projection.latest ? `, anywhere between ${fmtDate(projection.earliest)} and ${fmtDate(projection.latest)}` : `, as early as ${fmtDate(projection.earliest)} (it could take much longer)`}.
                </p>
              ) : (
                <p className="text-sm text-white/75">{NONE_TEXT[projection?.reason ?? "no_trend"]}</p>
              )}
              <p className="mt-2 text-xs text-white/65">{ESTIMATE_NOTE}</p>
            </>
          )}
        </Card>

        <Card title="About you">
          <form onSubmit={submitAbout} noValidate className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="label">
              Height (cm)
              <input className="input mt-1" inputMode="decimal" placeholder={profile?.height_cm ? String(profile.height_cm) : "e.g. 175"} value={height} onChange={(e) => setHeight(e.target.value)} />
            </label>
            <label className="label">
              Birth year
              <input className="input mt-1" inputMode="numeric" placeholder={profile?.birth_year ? String(profile.birth_year) : "e.g. 1995"} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} />
            </label>
            <label className="label">
              Sex (for the calorie formula)
              <select className="input mt-1" value={sex || profile?.sex || ""} onChange={(e) => setSex(e.target.value as Sex)}>
                <option value="">Not set</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </label>
            <label className="label">
              Activity
              <select className="input mt-1" value={activity || profile?.activity_level || ""} onChange={(e) => setActivity(e.target.value as ActivityLevel)}>
                <option value="">Not set</option>
                {(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((a) => <option key={a} value={a}>{ACTIVITY_LABELS[a]}</option>)}
              </select>
            </label>
            {aboutErr && <p className="text-xs text-red-300 sm:col-span-2">{aboutErr}</p>}
            <button className="btn sm:col-span-2" disabled={saveAbout.isPending}>Save</button>
            <p className="text-xs text-white/60 sm:col-span-2">Used only for the calculator and weight-loss safety checks. Weight-loss goals are for adults.</p>
          </form>
        </Card>

        <Card title="Calorie deficit calculator" className="lg:col-span-2">
          {!profileComplete ? (
            <p className="text-sm text-white/70">Fill in About you (height, birth year, sex, activity) to use the calculator.</p>
          ) : !latestKg ? (
            <p className="text-sm text-white/70">Log your weight on the Fitness page to use the calculator.</p>
          ) : (
            <>
              <label className="label max-w-xs">
                Weekly loss you want (kg)
                <input className="input mt-1" inputMode="decimal" value={weekly} onChange={(e) => { setWeekly(e.target.value); setCalcErr(null); }} />
              </label>
              {w.error && <p className="mt-1 text-xs text-red-300">{w.error}</p>}
              {calc && !calc.eligible && (
                <ul className="mt-3 list-disc pl-5 text-sm text-yellow-200">{calc.reasons.map((x) => <li key={x}>{x}</li>)}</ul>
              )}
              {calc?.eligible && (
                <div className="mt-3 space-y-3 text-sm">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <MiniStat label="Maintenance" value={`${calc.tdee.toLocaleString()}`} hint="kcal/day (estimate)" />
                    <MiniStat label="BMR" value={calc.bmr.toLocaleString()} hint="kcal/day" />
                    <MiniStat label="BMI" value={kg(bmi(latestKg, Number(profile!.height_cm)), 1)} />
                    <MiniStat label="Suggested intake" value={`${calc.intake.toLocaleString()}`} hint={`kcal/day · ~${kg(calc.achievedWeeklyLossKg, 2)} kg/week`} />
                  </div>
                  <p className="sr-only">
                    Maintenance (estimate): {calc.tdee.toLocaleString()} kcal/day · BMR {calc.bmr.toLocaleString()} · BMI {kg(bmi(latestKg, Number(profile!.height_cm)), 1)}. Suggested intake: {calc.intake.toLocaleString()} kcal/day (about {kg(calc.achievedWeeklyLossKg, 2)} kg/week)
                  </p>
                  {calc.limits.map((l) => <p key={l} className="text-xs text-yellow-200">{l}</p>)}
                  {g && g.direction === "loss" && calc.achievedWeeklyLossKg > 0 && (
                    <p className="text-xs text-white/70">
                      At this steady pace you would reach {kg(g.target_weight_kg, 1)} kg around {planDate(latestKg, g.target_weight_kg, calc.achievedWeeklyLossKg, today)
                        ? fmtDate(planDate(latestKg, g.target_weight_kg, calc.achievedWeeklyLossKg, today)!) : "n/a"} (a plan, not a prediction).
                    </p>
                  )}
                  <button className="btn-ghost" disabled={applyIntake.isPending} onClick={() => {
                    const v = validateCalorieGoal(String(calc.intake));
                    setCalcErr(v.error);
                    if (v.value != null) applyIntake.mutate(v.value);
                  }}>Use as my daily calorie goal</button>
                  {calcErr && <p className="text-xs text-red-300">{calcErr}</p>}
                </div>
              )}
              <p className="mt-3 text-xs text-white/65">{ESTIMATE_NOTE} Uses the Mifflin-St Jeor formula and about 7,700 kcal per kg. Never suggests less than your BMR or 1,200 (women) / 1,500 (men) kcal.</p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
