import { describe, expect, it } from "vitest";
import {
  addDays,
  ageFromBirthYear,
  bmi,
  bmr,
  bodyLevelInfo,
  daysBetween,
  describeWeighInStatus,
  measurementChanges,
  milestoneWeights,
  nearestOnOrBefore,
  planDate,
  projectFromTrend,
  suggestIntake,
  tdee,
  validateBirthYear,
  validateHeightCm,
  validateStepKg,
  validateTargetWeightKg,
  validateWeeklyLossKg,
  weightForBmi,
  weightTrend,
  type BodyGoal,
  type WeighInPoint,
} from "./index";

describe("energy math (Mifflin-St Jeor)", () => {
  it("matches hand-computed values", () => {
    expect(bmr("male", 80, 180, 30)).toBe(1780); // 800 + 1125 - 150 + 5
    expect(bmr("female", 60, 165, 25)).toBeCloseTo(1345.25);
    expect(tdee(1780, "moderate")).toBeCloseTo(2759);
    expect(bmi(80, 180)).toBeCloseTo(24.69, 1);
    expect(weightForBmi(18.5, 175)).toBeCloseTo(56.66, 1);
    expect(ageFromBirthYear(1990, "2026-11-03")).toBe(36);
  });
});

describe("suggestIntake guardrails", () => {
  const base = { sex: "male", age: 30, heightCm: 180, weightKg: 80, activity: "moderate", weeklyLossKg: 0.5 } as const;

  it("suggests maintenance minus the deficit for a moderate goal", () => {
    const r = suggestIntake(base);
    expect(r.eligible).toBe(true);
    if (!r.eligible) return;
    expect(r.tdee).toBe(2759);
    expect(r.intake).toBe(2210); // 2759 - 550 = 2209, rounded to 10
    expect(r.achievedWeeklyLossKg).toBeCloseTo(0.5, 1);
    expect(r.limits).toEqual([]);
  });

  it("never goes below the floor and reports the loss actually achievable", () => {
    const r = suggestIntake({ ...base, weeklyLossKg: 0.8 }); // would need 2759 - 880 = 1879, ok; try bigger via sedentary female
    expect(r.eligible).toBe(true);
    const f = suggestIntake({ sex: "female", age: 40, heightCm: 160, weightKg: 62, activity: "sedentary", weeklyLossKg: 0.6 });
    expect(f.eligible).toBe(true);
    if (!f.eligible) return;
    expect(f.intake).toBeGreaterThanOrEqual(f.floor);
    expect(f.floor).toBeGreaterThanOrEqual(1200);
    expect(f.achievedWeeklyLossKg).toBeLessThan(0.6);
    expect(f.limits.join(" ")).toMatch(/lowest this app will suggest/);
  });

  it("caps the weekly rate at 1% of body weight", () => {
    const r = suggestIntake({ ...base, weightKg: 60, weeklyLossKg: 1 });
    expect(r.eligible).toBe(true);
    if (!r.eligible) return;
    expect(r.limits.join(" ")).toMatch(/Capped at 0\.60 kg/);
    expect(r.achievedWeeklyLossKg).toBeLessThanOrEqual(0.61);
  });

  it("refuses minors, underweight users and underweight targets", () => {
    expect(suggestIntake({ ...base, age: 17 })).toMatchObject({ eligible: false });
    const under = suggestIntake({ ...base, weightKg: 55, heightCm: 180 });
    expect(under).toMatchObject({ eligible: false });
    const lowTarget = suggestIntake({ ...base, targetWeightKg: 55 });
    expect(lowTarget.eligible).toBe(false);
    if (!lowTarget.eligible) expect(lowTarget.reasons.join(" ")).toMatch(/BMI below 18\.5/);
    expect(suggestIntake({ ...base, weeklyLossKg: 0 })).toMatchObject({ eligible: false });
  });
});

describe("weight trend + projected dates", () => {
  const today = "2026-03-30";
  const line = (n: number, startKg: number, perDay: number): WeighInPoint[] =>
    Array.from({ length: n }, (_, i) => ({ day: addDays(today, -(n - 1 - i) * 2), kg: Math.round((startKg + perDay * i * 2) * 100) / 100 }));

  it("needs enough points over enough days, else no trend", () => {
    expect(weightTrend(line(3, 80, -0.1), today)).toBeNull(); // too few
    expect(weightTrend([{ day: today, kg: 80 }, { day: addDays(today, -3), kg: 80.2 }, { day: addDays(today, -5), kg: 80.3 }, { day: addDays(today, -6), kg: 80.4 }], today)).toBeNull(); // too short a span
    expect(weightTrend(line(10, 80, -0.1), today)).not.toBeNull();
  });

  it("recovers an exact linear trend", () => {
    const t = weightTrend(line(10, 80, -0.1), today)!;
    expect(t.kgPerWeek).toBeCloseTo(-0.7, 2);
    expect(t.seKgPerWeek).toBeCloseTo(0, 5);
    expect(t.fittedKg).toBeCloseTo(line(10, 80, -0.1)[9].kg, 2);
  });

  it("ignores weigh-ins outside the window or in the future", () => {
    const pts = [...line(10, 80, -0.1), { day: addDays(today, -60), kg: 120 }, { day: addDays(today, 5), kg: 10 }];
    const t = weightTrend(pts, today)!;
    expect(t.n).toBe(10);
  });

  it("projects a RANGE of dates, never a single day", () => {
    const noisy: WeighInPoint[] = [80, 79.8, 80.1, 79.4, 79.5, 79.0, 79.2, 78.7, 78.9, 78.4].map((kg, i) => ({ day: addDays(today, -(9 - i) * 2), kg }));
    const trend = weightTrend(noisy, today)!;
    const p = projectFromTrend(trend, 75, today);
    expect(p.kind).toBe("range");
    if (p.kind !== "range") return;
    expect(p.earliest <= p.expected).toBe(true);
    expect(p.latest === null || p.expected <= p.latest).toBe(true);
    expect(p.earliest > today).toBe(true);
  });

  it("says no when a date would not be honest", () => {
    const flat = weightTrend(line(10, 80, 0), today)!;
    expect(projectFromTrend(flat, 75, today)).toEqual({ kind: "none", reason: "flat" });
    const gaining = weightTrend(line(10, 80, 0.1), today)!;
    expect(projectFromTrend(gaining, 75, today)).toEqual({ kind: "none", reason: "wrong_direction" });
    expect(projectFromTrend(null, 75, today)).toEqual({ kind: "none", reason: "no_trend" });
    const slow = weightTrend(line(10, 80, -0.01), today)!;
    expect(projectFromTrend(slow, 60, today)).toMatchObject({ kind: "none" });
    const reached = weightTrend(line(10, 80, -0.1), today)!;
    expect(projectFromTrend(reached, reached.fittedKg, today)).toEqual({ kind: "none", reason: "reached" });
  });

  it("works for gain goals too", () => {
    const gaining = weightTrend(line(10, 70, 0.1), today)!;
    const p = projectFromTrend(gaining, 80, today);
    expect(p.kind).toBe("range");
  });

  it("plan dates come from a steady weekly rate", () => {
    expect(planDate(80, 75, 0.5, "2026-01-01")).toBe(addDays("2026-01-01", 70));
    expect(planDate(80, 80, 0.5, "2026-01-01")).toBeNull();
    expect(planDate(80, 75, 0, "2026-01-01")).toBeNull();
  });
});

describe("goal + level helpers", () => {
  const goal = (over: Partial<BodyGoal> = {}): BodyGoal => ({
    id: "g", start_weight_kg: 80, target_weight_kg: 75, step_kg: 1, start_day: "2026-01-01",
    direction: "loss", created_at: "", archived_at: null, final_level: null, ...over,
  });

  it("lists milestone weights for loss and gain goals", () => {
    expect(milestoneWeights(goal()).map((m) => m.weightKg)).toEqual([79, 78, 77, 76, 75]);
    expect(milestoneWeights(goal({ start_weight_kg: 70, target_weight_kg: 72.5, direction: "gain", step_kg: 0.5 })).map((m) => m.weightKg)).toEqual([70.5, 71, 71.5, 72, 72.5]);
    expect(milestoneWeights(goal({ target_weight_kg: 79.5 }))).toEqual([]);
  });

  it("BODY LEVEL is 1 + unlocked milestones and knows the next weight", () => {
    expect(bodyLevelInfo(goal(), 0)).toMatchObject({ level: 1, maxLevel: 6, nextMilestoneKg: 79 });
    expect(bodyLevelInfo(goal(), [{ k: 1 }, { k: 2 }])).toMatchObject({ level: 3, unlocked: 2, nextMilestoneKg: 77 });
    expect(bodyLevelInfo(goal(), 5)).toMatchObject({ level: 6, nextMilestoneKg: null });
  });

  it("date helpers", () => {
    expect(daysBetween("2026-03-01", "2026-03-31")).toBe(30);
    const rows = [{ day: "2026-01-01", v: 1 }, { day: "2026-02-01", v: 2 }, { day: "2026-03-01", v: 3 }];
    expect(nearestOnOrBefore(rows, "2026-02-15")?.v).toBe(2);
    expect(nearestOnOrBefore(rows, "2025-12-31")).toBeNull();
  });

  it("measurement changes only compare values present on both dates", () => {
    const before = { waist_cm: 90, chest_cm: 100, hips_cm: null };
    const after = { waist_cm: 86.5, chest_cm: null, hips_cm: 99 };
    expect(measurementChanges(before, after)).toEqual([{ key: "waist_cm", before: 90, after: 86.5, change: -3.5 }]);
    expect(measurementChanges(null, after)).toEqual([]);
  });
});

describe("phase 4 validation", () => {
  it("height, birth year, target, step, weekly loss", () => {
    expect(validateHeightCm("175.5").value).toBe(175.5);
    for (const bad of ["", "99", "251", "abc"]) expect(validateHeightCm(bad).error, bad).toBeTruthy();
    expect(validateBirthYear("1990", 2026).value).toBe(1990);
    for (const bad of ["1800", "2027", "19.5", ""]) expect(validateBirthYear(bad, 2026).error, bad).toBeTruthy();
    expect(validateTargetWeightKg("72,5").value).toBe(72.5);
    for (const bad of ["39", "301", ""]) expect(validateTargetWeightKg(bad).error, bad).toBeTruthy();
    expect(validateStepKg("1").value).toBe(1);
    for (const bad of ["0.4", "5.1", "x"]) expect(validateStepKg(bad).error, bad).toBeTruthy();
    expect(validateWeeklyLossKg("0.5").value).toBe(0.5);
    for (const bad of ["0", "-1", "2.5", ""]) expect(validateWeeklyLossKg(bad).error, bad).toBeTruthy();
  });
});

describe("verification guidance", () => {
  const rules = { tolerance_kg: 0.5, photo_window_hours: 36 };
  const s = (status: "verified" | "awaiting_confirmation" | "needs_photo" | "backdated") => ({ status, day: "2026-03-01", confirm_after: "2026-03-04T10:00:00Z" });
  it("explains every state with the rule values it was given", () => {
    expect(describeWeighInStatus(s("verified"), rules).tone).toBe("good");
    const wait = describeWeighInStatus(s("awaiting_confirmation"), rules);
    expect(wait.tone).toBe("wait");
    expect(wait.hint).toMatch(/2026-03-04/);
    expect(wait.hint).toMatch(/0\.5 kg/);
    const photo = describeWeighInStatus(s("needs_photo"), rules);
    expect(photo.hint).toMatch(/2026-03-01/);
    expect(photo.hint).toMatch(/36 hours/);
    expect(describeWeighInStatus(s("backdated"), rules).tone).toBe("muted");
  });
});
