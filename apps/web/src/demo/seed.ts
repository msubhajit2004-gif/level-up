import { PLACEMENT_SUGGESTIONS, addDays, deviceTimeZone, type Food } from "@levelup/shared";
import { refreshBodyMilestones } from "./body";
import { emptyDb, type UserDb } from "./db";
import { type Env, rows } from "./env";
import { loadFoods } from "./foods";
import { refreshAchievements } from "./rpc";
import { awardXp } from "./xp";
import { at, localDay, mondayOf, mulberry32, uuid, type Row } from "./util";

export async function seedFreshUser(userId: string, displayName: string, now: Date = new Date()): Promise<UserDb> {
  const tz = deviceTimeZone() || "UTC";
  const db = emptyDb();
  const env: Env = { userId, db, now: () => now };
  const T = localDay(now, tz);
  const add = (table: string, row: Row) => (rows(env, table).push(row), row);

  // 1. Profile: Fresh user with Level 1, 0 XP
  add("profiles", {
    id: userId,
    display_name: displayName,
    daily_step_goal: 8000,
    daily_calorie_goal: 2200,
    daily_water_goal_ml: 2500,
    height_cm: 178,
    sex: "male",
    birth_year: Number(T.slice(0, 4)) - 25,
    activity_level: "moderate",
    timezone: tz,
    health_synced_at: null,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });

  // 2. Starter habits with 0 completions - uncompleted and ready to do
  const STARTER_HABITS = [
    "Morning workout",
    "Read 20 pages",
    "Drink 2.5 L of water",
    "Meditate 10 minutes",
    "Deep study block",
    "Journal before bed",
  ];
  STARTER_HABITS.forEach((title) => {
    add("habits", {
      id: uuid(),
      user_id: userId,
      title,
      created_at: now.toISOString(),
      archived_at: null,
    });
  });

  // 3. Starter goals (open and uncompleted)
  const STARTER_GOALS: [string, number | null][] = [
    ["Run a 5K", 30],
    ["Read 12 books this year", 120],
    ["Complete first 30-day streak", 30],
  ];
  STARTER_GOALS.forEach(([title, inDays]) => {
    add("goals", {
      id: uuid(),
      user_id: userId,
      title,
      target_date: inDays == null ? null : addDays(T, inDays),
      completed_at: null,
      created_at: now.toISOString(),
    });
  });

  return db;
}

/**
 * Sample data for the preview. Everything is relative to "today" in the browser's timezone and generated from a fixed seed, so
 * it looks the same every time and always ends today. XP, streaks, milestones and badges are produced by the SAME rules the
 * app uses (awardXp, the BODY LEVEL verification, the achievement thresholds), not typed in.
 */
export async function seedUser(userId: string, displayName: string, now: Date = new Date()): Promise<UserDb> {
  const tz = deviceTimeZone() || "UTC";
  const db = emptyDb();
  const env: Env = { userId, db, now: () => now };
  const rng = mulberry32(20240607);
  // Older history (about a year back) comes from its OWN random stream, so adding it never changes any of the recent data below.
  const rngOld = mulberry32(20240608);
  const OLD = 340; // how many days back the sample account's history reaches
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  const between = (a: number, b: number) => a + rng() * (b - a);
  const T = localDay(now, tz);
  const D = (i: number) => addDays(T, -i); // i days ago
  /** A wall-clock time on a day, never in the future. */
  const when = (day: string, h: number, m = 0, backoffMin = 0): string => {
    const t = Date.parse(at(day, h, m, tz));
    return new Date(Math.min(t, now.getTime() - backoffMin * 60_000)).toISOString();
  };
  const add = (table: string, row: Row) => (rows(env, table).push(row), row);

  // ---------------------------------------------------------------- profile
  rows(env, "profiles").push({
    id: userId, display_name: displayName, daily_step_goal: 8000, daily_calorie_goal: 2200, daily_water_goal_ml: 2500,
    height_cm: 178, sex: "male", birth_year: Number(T.slice(0, 4)) - 25, activity_level: "moderate", timezone: tz,
    health_synced_at: new Date(now.getTime() - 2 * 3_600_000).toISOString(), created_at: when(D(OLD + 15), 9), updated_at: when(D(1), 9),
  });

  // ---------------------------------------------------------------- habits (including the NO GOON CHALLENGE streak)
  const HABITS = [
    { title: "Morning workout", streak: 5, today: true, p: 0.65, age: 62 },
    { title: "Read 20 pages", streak: 9, today: true, p: 0.7, age: 62 },
    { title: "Drink 2.5 L of water", streak: 3, today: false, p: 0.8, age: 62 },
    { title: "Meditate 10 minutes", streak: 21, today: true, p: 0.7, age: 62 },
    { title: "Deep study block", streak: 2, today: false, p: 0.6, age: 62 },
    { title: "Journal before bed", streak: 0, today: false, p: 0.5, age: 62 },
    { title: "No goon challenge", streak: 12, today: false, p: 0.6, age: 20 },
  ];
  const completions: { c: Row; at: Date }[] = [];
  HABITS.forEach((h, k) => {
    const habit = add("habits", { id: uuid(), user_id: userId, title: h.title, created_at: when(D(h.age >= 62 ? OLD + 10 : h.age), 8), archived_at: null });
    const s0 = h.today ? 0 : 1;
    const run = h.streak + (h.today ? 1 : 0); // consecutive done days ending today (or yesterday)
    for (let i = s0; i < h.age; i++) {
      const done = i < s0 + run ? true : i === s0 + run ? false : rng() < h.p;
      if (!done) continue;
      const day = D(i);
      const ts = when(day, 7 + ((k * 3 + i) % 12), (k * 13 + i * 7) % 60, 10 * (k + 1));
      const c = add("habit_completions", { id: uuid(), habit_id: habit.id, user_id: userId, day, created_at: ts });
      completions.push({ c, at: new Date(ts) });
    }
    // Before that: a quiet 5-day gap, then a lighter routine going back to the start of the sample history.
    if (h.age >= 62) {
      for (let i = h.age + 5; i < OLD; i++) {
        if (rngOld() >= h.p * 0.14) continue; // lighter than the recent routine: older days are far from perfect
        const day = D(i);
        const ts = when(day, 7 + ((k * 3 + i) % 12), (k * 13 + i * 7) % 60);
        const c = add("habit_completions", { id: uuid(), habit_id: habit.id, user_id: userId, day, created_at: ts });
        completions.push({ c, at: new Date(ts) });
      }
    }
  });
  // Pay XP in time order so the rolling 24-hour caps behave exactly as they would have.

  // ---------------------------------------------------------------- goals
  const ACTIVE_GOALS: [string, number | null][] = [
    ["Run a 10K in under 55 minutes", 40], ["Solve 150 DSA problems", 60], ["Ship the portfolio website", 21],
    ["Read 12 books this year", 120], ["Save for a new laptop", null],
  ];
  ACTIVE_GOALS.forEach(([title, inDays], i) =>
    add("goals", { id: uuid(), user_id: userId, title, target_date: inDays == null ? null : addDays(T, inDays), completed_at: null, created_at: when(D(30 - i * 4), 10) }),
  );
  const DONE_GOALS = ["Finish the Operating Systems notes", "Complete a 5K run", "Set up a weekly meal-prep routine", "Build a resume draft", "Do a 30-day stretching streak", "Read 'Atomic Habits'", "Solve 25 DSA problems"];
  const goalEvents: { g: Row; at: Date }[] = [];
  DONE_GOALS.forEach((title, i) => {
    const day = D(4 + i * 9);
    const doneAt = when(day, 18, 20);
    const g = add("goals", { id: uuid(), user_id: userId, title, target_date: null, completed_at: doneAt, created_at: when(addDays(day, -14), 10) });
    goalEvents.push({ g, at: new Date(doneAt) });
  });

  // ---------------------------------------------------------------- fitness
  const WORKOUTS: [string, string, number][] = [
    ["strength", "Push day: chest, shoulders, triceps", 55], ["strength", "Pull day: back and biceps", 50], ["strength", "Leg day: squats and deadlifts", 60],
    ["cardio", "5 km easy run", 32], ["cardio", "Intervals: 6 x 400 m", 38], ["cardio", "Cycling, steady pace", 45],
    ["flexibility", "Yoga flow", 30], ["flexibility", "Mobility and stretching", 20], ["sport", "Football with friends", 70],
  ];
  const workoutEvents: { w: Row; at: Date }[] = [];
  for (let i = 0; i < 60; i++) {
    const wd = (new Date(D(i) + "T00:00:00Z").getUTCDay() + 6) % 7; // 0 = Monday
    const train = i === 0 || (i > 0 && ([0, 1, 3, 4, 5].includes(wd) ? rng() < 0.78 : rng() < 0.2));
    if (!train) continue;
    const [kind, title, base] = i === 0 ? WORKOUTS[0] : WORKOUTS[(i * 5 + wd) % WORKOUTS.length];
    const ts = when(D(i), 6 + (i % 3), 40, 20);
    const w = add("workouts", {
      id: uuid(), user_id: userId, day: D(i), kind, title, duration_min: Math.round(base + between(-6, 8)),
      notes: i % 9 === 0 ? "Felt strong today. Added a little weight on the main lifts." : null, created_at: ts,
    });
    workoutEvents.push({ w, at: new Date(ts) });
  }
  for (let i = 66; i < OLD; i++) {
    const wd = (new Date(D(i) + "T00:00:00Z").getUTCDay() + 6) % 7;
    if (rngOld() >= ([0, 1, 3, 4, 5].includes(wd) ? 0.28 : 0.07)) continue;
    const [kind, title, base] = WORKOUTS[(i * 5 + wd) % WORKOUTS.length];
    const ts = when(D(i), 6 + (i % 3), 40);
    const w = add("workouts", {
      id: uuid(), user_id: userId, day: D(i), kind, title, duration_min: Math.round(base + (rngOld() * 14 - 6)), notes: null, created_at: ts,
    });
    workoutEvents.push({ w, at: new Date(ts) });
  }

  // ---------------------------------------------------------------- BODY VISION
  const weighDays: number[] = [];
  for (let i = 44; i >= 0; i--) if (i === 44 || i === 0 || i % 7 === 4 || i % 7 === 0 || rng() < 0.62) weighDays.push(i);
  const weightAt = (i: number) => (i === 44 ? 82.4 : Math.round((82.4 - (3.3 * (44 - i)) / 44 + between(-0.25, 0.25)) * 10) / 10);
  const weighTime = (i: number) => when(D(i), 7, 10 + Math.floor(rng() * 25), 5);
  const weights = weighDays.map((i) => {
    const ts = weighTime(i);
    return add("weight_logs", { id: uuid(), user_id: userId, day: D(i), weight_kg: i === 0 ? 79.1 : weightAt(i), source: "manual", created_at: ts, updated_at: ts });
  });
  add("body_goals", {
    id: uuid(), user_id: userId, start_weight_kg: 82.4, target_weight_kg: 76, step_kg: 1, start_day: D(44), direction: "loss",
    created_at: when(D(44), 6, 55), archived_at: null, final_level: null,
  });
  const nearest = (target: number) => weighDays.reduce((best, d) => (Math.abs(d - target) < Math.abs(best - target) ? d : best), weighDays[0]);
  // Weekly progress photos plus one on the recent weigh-ins, so BODY LEVEL follows the current weight: a milestone only
  // unlocks from a weigh-in that has a same-day photo AND a later confirming weigh-in, and without these photos the level
  // would lag the scale (79.1 kg shown next to "next level at 79.4 kg").
  const photoDays = [...new Set([44, 37, 30, 23, 16, 9, 6, 4, 0].map(nearest))];
  photoDays.forEach((i, n) => {
    const wl = weights.find((w) => w.day === D(i))!;
    for (const pose of n % 3 === 0 ? ["front", "side", "back"] : ["front"]) {
      add("body_photos", {
        id: uuid(), user_id: userId, day: D(i), pose, storage_path: `${userId}/body/seed-${pose}-${D(i)}.svg`,
        note: n === 0 ? "Starting point" : null, created_at: new Date(Date.parse(wl.updated_at) + 12 * 60_000).toISOString(),
      });
    }
  });
  refreshBodyMilestones(env);
  // Give each milestone the date it was actually earned (the first verified weigh-in at or below it), not "now".
  for (const m of rows(env, "body_milestones")) {
    const hit = weights.find((w) => w.weight_kg <= m.weight_kg);
    if (hit) m.unlocked_at = new Date(Math.min(now.getTime(), Date.parse(hit.updated_at) + 3 * 86_400_000)).toISOString();
  }
  [42, 35, 28, 21, 14, 7, 0].forEach((i, n) => {
    const ts = when(D(i), 7, 45, 5);
    add("body_measurements", {
      id: uuid(), user_id: userId, day: D(i), waist_cm: Math.round((88 - n * 0.45) * 10) / 10, chest_cm: Math.round((100 + n * 0.2) * 10) / 10,
      hips_cm: Math.round((98 - n * 0.25) * 10) / 10, arm_cm: Math.round((34.5 + n * 0.12) * 10) / 10, thigh_cm: Math.round((58 - n * 0.13) * 10) / 10,
      neck_cm: 38, source: "manual", created_at: ts, updated_at: ts,
    });
  });

  // ---------------------------------------------------------------- steps
  for (let i = 29; i >= 0; i--) {
    const synced = i >= 1 && i <= 9;
    add("daily_steps", {
      user_id: userId, day: D(i), steps: i === 0 ? 4310 : Math.round(between(5200, 11800)), source: synced ? "health_connect" : "manual",
      updated_at: when(D(i), 22, 0, 5),
    });
  }

  // ---------------------------------------------------------------- nutrition (real USDA entries)
  // Foods are matched on their exact USDA description (never a fuzzy search), so every sample meal is a real database entry.
  const allFoods = (await loadFoods()).filter((f) => f.fdc_id < 9_000_000); // USDA only, so the sample data stays the same
  const foodCache = new Map<string, Food>();
  const food = (prefix: string): Food => {
    let hit = foodCache.get(prefix);
    if (!hit) {
      hit = allFoods.filter((f) => f.description.startsWith(prefix)).sort((x, y) => x.description.length - y.description.length)[0];
      if (!hit) throw new Error(`demo seed: no USDA food starts with "${prefix}"`);
      foodCache.set(prefix, hit);
    }
    return hit;
  };
  const MEALS: Record<string, [string, number][][]> = {
    breakfast: [
      [["Cereals, oats, regular and quick, not fortified, dry", 60], ["Bananas, raw", 118], ["Milk, whole, 3.25% milkfat, with added vitamin D", 244]],
      [["Egg, whole, cooked, hard-boiled", 100], ["Bread, whole-wheat, commercially prepared", 70], ["Apples, raw, with skin", 182]],
    ],
    lunch: [
      [["Chicken, broilers or fryers, breast, meat only, cooked, roasted", 150], ["Rice, white, long-grain, regular, cooked, enriched", 180], ["Broccoli, cooked, boiled, drained, without salt", 90], ["Oil, olive, salad or cooking", 10]],
      [["Lentils, mature seeds, cooked, boiled, without salt", 200], ["Rice, brown, long-grain, cooked", 160], ["Spinach, cooked, boiled, drained, without salt", 90]],
      [["Fish, salmon, Atlantic, farmed, cooked, dry heat", 140], ["Potatoes, baked, flesh and skin, without salt", 170], ["Carrots, cooked, boiled, drained, without salt", 80]],
    ],
    dinner: [
      [["Beef, ground, 85% lean meat / 15% fat, patty, cooked, broiled", 120], ["Pasta, cooked, enriched, without added salt", 200], ["Tomatoes, red, ripe, raw, year round average", 120]],
      [["Tofu, raw, regular, prepared with calcium sulfate", 150], ["Rice, white, long-grain, regular, cooked, enriched", 160], ["Peppers, sweet, red, raw", 100]],
    ],
    snack: [[["Nuts, almonds", 28], ["Apples, raw, with skin", 182]], [["Yogurt, plain, low fat", 170], ["Blueberries, raw", 80]]],
  };
  const times: Record<string, [number, number]> = { breakfast: [8, 10], lunch: [13, 5], dinner: [20, 0], snack: [16, 30] };
  for (let i = 29; i >= 0; i--) {
    for (const type of ["breakfast", "lunch", "dinner", "snack"] as const) {
      if (type === "snack" && rng() < 0.3) continue;
      const [h, m] = times[type];
      if (i === 0 && (type === "dinner" || type === "snack") && Date.parse(at(T, h, m, tz)) > now.getTime()) continue;
      const set = pick(MEALS[type]);
      let k = 0;
      for (const [q, grams] of set) {
        const f = food(q);
        const id = f.fdc_id;
        const g = Math.round(grams * between(0.9, 1.1));
        const r1 = (x: number) => Math.round(x * 10) / 10;
        add("meal_logs", {
          id: uuid(), user_id: userId, day: D(i), meal_type: type, food_id: id, grams: g, kcal: r1((f.kcal_100g * g) / 100),
          protein_g: r1((f.protein_100g * g) / 100), carbs_g: r1((f.carbs_100g * g) / 100), fat_g: r1((f.fat_100g * g) / 100),
          created_at: when(D(i), h, m + k, 3 + (3 - Math.min(k, 3))), updated_at: when(D(i), h, m + k, 3),
        });
        k++;
      }
    }
  }
  (["breakfast", "lunch"] as const).forEach((type) =>
    add("meal_photos", {
      id: uuid(), user_id: userId, day: T, meal_type: type, storage_path: `${userId}/meals/seed-${type}-${T}.svg`,
      caption: type === "breakfast" ? "Oats with banana" : "Chicken, rice and broccoli", created_at: when(T, type === "breakfast" ? 8 : 13, 20, 2),
    }),
  );

  // ---------------------------------------------------------------- academics
  const SUBJECTS = ["Data Structures & Algorithms", "Operating Systems", "Database Systems", "Computer Networks", "Discrete Mathematics"];
  const subjects = SUBJECTS.map((name, i) => add("subjects", { id: uuid(), user_id: userId, name, archived_at: null, created_at: when(D(60 - i), 9) }));
  const OPEN_TASKS: [string, number | null, number | null, number][] = [
    ["Revise process scheduling notes", -1, 45, 1], ["Finish DBMS assignment 3", 0, 90, 2], ["Practice graph traversal problems", 1, 60, 0],
    ["Read chapter 5: transport layer", 2, 50, 3], ["Prepare for OS quiz", 4, 120, 1], ["Write the SQL normalization summary", 7, 40, 2],
    ["Solve discrete maths problem set", 10, 90, 4], ["Plan the mini-project report", null, null, 0],
  ];
  OPEN_TASKS.forEach(([title, due, est, s], i) =>
    add("study_tasks", { id: uuid(), user_id: userId, subject_id: subjects[s].id, title, due_date: due == null ? null : addDays(T, due), est_minutes: est, done_at: null, created_at: when(D(12 - i), 9) }),
  );
  ["Summarize the memory management chapter", "Complete lab report 2", "Solve 10 array problems", "Revise normal forms", "Subnetting practice sheet", "Binary trees reading"].forEach((title, i) =>
    add("study_tasks", { id: uuid(), user_id: userId, subject_id: subjects[i % 5].id, title, due_date: addDays(T, -(i + 2)), est_minutes: 60, done_at: when(D(i + 1), 17, 30), created_at: when(D(i + 9), 9) }),
  );
  const focusEvents: { s: Row; at: Date }[] = [];
  for (let i = 30; i >= 1; i--) {
    const n = i === 1 ? 2 : rng() < 0.2 ? 0 : rng() < 0.5 ? 1 : 2;
    for (let j = 0; j < n; j++) {
      const planned = pick([25, 25, 45, 50]);
      const start = Date.parse(at(D(i), 10 + j * 4, 15, tz));
      const abandoned = rng() < 0.08;
      const s = add("focus_sessions", {
        id: uuid(), user_id: userId, subject_id: pick(subjects).id, task_id: null, planned_minutes: planned, started_at: new Date(start).toISOString(),
        completed_at: abandoned ? null : new Date(start + planned * 60_000 + 20_000).toISOString(),
        abandoned_at: abandoned ? new Date(start + 9 * 60_000).toISOString() : null, credited_minutes: abandoned ? null : planned,
      });
      if (!abandoned) focusEvents.push({ s, at: new Date(s.completed_at) });
    }
  }
  // Older focus sessions (same quiet gap, lighter routine).
  for (let i = 66; i < OLD; i++) {
    const n = rngOld() < 0.72 ? 0 : rngOld() < 0.7 ? 1 : 2;
    for (let j = 0; j < n; j++) {
      const planned = [25, 25, 45, 50][Math.floor(rngOld() * 4)];
      const start = Date.parse(at(D(i), 10 + j * 4, 15, tz));
      const s = add("focus_sessions", {
        id: uuid(), user_id: userId, subject_id: subjects[Math.floor(rngOld() * subjects.length)].id, task_id: null, planned_minutes: planned,
        started_at: new Date(start).toISOString(), completed_at: new Date(start + planned * 60_000 + 20_000).toISOString(), abandoned_at: null, credited_minutes: planned,
      });
      focusEvents.push({ s, at: new Date(s.completed_at) });
    }
  }
  // Six 25-minute sessions finished earlier today, so the "Deep focus" weekly challenge is complete and ready to claim.
  for (let j = 6; j >= 1; j--) {
    const done = new Date(now.getTime() - j * 28 * 60_000);
    const s = add("focus_sessions", {
      id: uuid(), user_id: userId, subject_id: subjects[0].id, task_id: null, planned_minutes: 25, started_at: new Date(done.getTime() - 25 * 60_000).toISOString(),
      completed_at: done.toISOString(), abandoned_at: null, credited_minutes: 25,
    });
    focusEvents.push({ s, at: done });
  }

  const DSA: [string, string, string, string][] = [
    ["Two Sum", "arrays", "easy", "two-sum"], ["Best Time to Buy and Sell Stock", "arrays", "easy", "best-time-to-buy-and-sell-stock"], ["Product of Array Except Self", "arrays", "medium", "product-of-array-except-self"],
    ["Maximum Subarray", "arrays", "medium", "maximum-subarray"], ["Container With Most Water", "arrays", "medium", "container-with-most-water"], ["Valid Anagram", "strings", "easy", "valid-anagram"],
    ["Longest Substring Without Repeating Characters", "strings", "medium", "longest-substring-without-repeating-characters"], ["Group Anagrams", "strings", "medium", "group-anagrams"],
    ["Reverse Linked List", "linked_list", "easy", "reverse-linked-list"], ["Merge Two Sorted Lists", "linked_list", "easy", "merge-two-sorted-lists"], ["Linked List Cycle", "linked_list", "easy", "linked-list-cycle"],
    ["Valid Parentheses", "stack_queue", "easy", "valid-parentheses"], ["Min Stack", "stack_queue", "medium", "min-stack"], ["Daily Temperatures", "stack_queue", "medium", "daily-temperatures"],
    ["Invert Binary Tree", "trees", "easy", "invert-binary-tree"], ["Maximum Depth of Binary Tree", "trees", "easy", "maximum-depth-of-binary-tree"], ["Validate Binary Search Tree", "trees", "medium", "validate-binary-search-tree"],
    ["Lowest Common Ancestor of a BST", "trees", "medium", "lowest-common-ancestor-of-a-binary-search-tree"], ["Binary Tree Level Order Traversal", "trees", "medium", "binary-tree-level-order-traversal"],
    ["Number of Islands", "graphs", "medium", "number-of-islands"], ["Clone Graph", "graphs", "medium", "clone-graph"], ["Course Schedule", "graphs", "medium", "course-schedule"],
    ["Climbing Stairs", "dp", "easy", "climbing-stairs"], ["House Robber", "dp", "medium", "house-robber"], ["Coin Change", "dp", "medium", "coin-change"], ["Longest Increasing Subsequence", "dp", "medium", "longest-increasing-subsequence"],
    ["Jump Game", "greedy", "medium", "jump-game"], ["Gas Station", "greedy", "medium", "gas-station"], ["Subsets", "backtracking", "medium", "subsets"], ["Permutations", "backtracking", "medium", "permutations"],
    ["Binary Search", "binary_search", "easy", "binary-search"], ["Search in Rotated Sorted Array", "binary_search", "medium", "search-in-rotated-sorted-array"], ["Koko Eating Bananas", "binary_search", "medium", "koko-eating-bananas"],
    ["Kth Largest Element in an Array", "heap", "medium", "kth-largest-element-in-an-array"], ["Top K Frequent Elements", "heap", "medium", "top-k-frequent-elements"], ["Find Median from Data Stream", "heap", "hard", "find-median-from-data-stream"],
    ["Pow(x, n)", "math", "medium", "powx-n"], ["Happy Number", "math", "easy", "happy-number"], ["Single Number", "bit", "easy", "single-number"], ["Number of 1 Bits", "bit", "easy", "number-of-1-bits"],
    ["Trapping Rain Water", "arrays", "hard", "trapping-rain-water"], ["Word Break", "dp", "medium", "word-break"], ["Merge k Sorted Lists", "linked_list", "hard", "merge-k-sorted-lists"], ["Edit Distance", "dp", "hard", "edit-distance"],
    ["Median of Two Sorted Arrays", "binary_search", "hard", "median-of-two-sorted-arrays"], ["N-Queens", "backtracking", "hard", "n-queens"],
  ];
  DSA.forEach(([title, topic, difficulty, slug], i) => {
    const r = rng();
    add("dsa_problems", {
      id: uuid(), user_id: userId, title, platform: "leetcode", url: `https://leetcode.com/problems/${slug}/`, difficulty, topic,
      status: difficulty === "hard" ? (r < 0.5 ? "attempted" : "review") : r < 0.82 ? "solved" : r < 0.92 ? "review" : "attempted",
      day: D(Math.floor((i * 40) / DSA.length) + (i % 3)), minutes: Math.round(between(15, 60)), notes: i % 11 === 0 ? "Revisit the optimal approach before the interview." : null,
      created_at: when(D(Math.floor((i * 40) / DSA.length)), 20, i % 50),
    });
  });
  const wanted = new Set(["aptitude", "technical", "dsa", "hr", "resume", "projects", "mock", "company"]);
  PLACEMENT_SUGGESTIONS.filter((s) => wanted.has(s.category)).slice(0, 14).forEach((s, i) =>
    add("placement_tasks", { id: uuid(), user_id: userId, category: s.category, title: s.title, due_date: null, done_at: i % 3 === 0 ? when(D(i + 2), 19, 0) : null, created_at: when(D(40 - i), 9) }),
  );
  const APPS: [string, string, string, number | null, number | null, string | null][] = [
    ["Orbit Systems", "Software Engineer Intern", "interview", 14, -3, "Technical round 2 scheduled. Revise system design basics."],
    ["Lumina Software", "Backend Developer", "oa", 9, null, "Online assessment link received; due this week."],
    ["Helix Data", "Data Engineer Intern", "applied", 6, null, null], ["Quantum Forge", "SDE Intern", "offer", 30, null, "Offer received. Reply by Friday."],
    ["BlueHarbor Tech", "Full-Stack Developer", "rejected", 24, null, "Position closed."], ["Nimbus Works", "Cloud Engineer Intern", "wishlist", null, null, "Applications open next month."],
  ];
  APPS.forEach(([company, role, status, ago, nextIn, notes], i) =>
    add("job_applications", {
      id: uuid(), user_id: userId, company, role, status, applied_on: ago == null ? null : D(ago), next_step_on: nextIn == null ? null : addDays(T, -nextIn), notes,
      created_at: when(D((ago ?? 3) + 1), 11), updated_at: when(D(i * 2 + 1), 12),
    }),
  );

  // ---------------------------------------------------------------- lifestyle
  for (let i = 27; i >= 0; i--) {
    if (i !== 0 && rng() < 0.08) continue;
    const bed = Date.parse(at(D(i + 1), 22, 40, tz)) + Math.round(between(-30, 70)) * 60_000;
    const hours = between(6.2, 8.4);
    const woke = bed + Math.round(hours * 60) * 60_000;
    if (woke > now.getTime() - 5 * 60_000) continue;
    add("sleep_logs", {
      id: uuid(), user_id: userId, day: localDay(new Date(woke), tz), slept_at: new Date(bed).toISOString(), woke_at: new Date(woke).toISOString(),
      quality: Math.max(1, Math.min(5, Math.round(hours - 3 + between(-0.8, 0.8)))), duration_min: Math.round((woke - bed) / 60_000), created_at: new Date(woke).toISOString(), updated_at: new Date(woke).toISOString(),
    });
  }
  for (let i = 29; i >= 0; i--) {
    const target = i === 0 ? 1250 : Math.round(between(1900, 2900) / 50) * 50;
    let sum = 0, k = 0;
    while (sum < target) {
      const ml = pick([250, 330, 500, 250]);
      add("water_logs", { id: uuid(), user_id: userId, day: D(i), ml, created_at: when(D(i), 8 + Math.floor(k * 1.1), (k * 17) % 60, 4) });
      sum += ml;
      k++;
    }
  }
  const ROUTINES: [string, string, string[]][] = [
    ["Morning routine", "morning", ["Make the bed", "Drink a glass of water", "10 minutes of stretching", "Plan the top 3 tasks"]],
    ["Evening wind-down", "evening", ["Phone away 30 minutes before bed", "Prepare tomorrow's bag", "Read for 15 minutes"]],
  ];
  ROUTINES.forEach(([name, period, steps], r) => {
    const routine = add("routines", { id: uuid(), user_id: userId, name, period, archived_at: null, created_at: when(D(40), 9) });
    steps.forEach((title, p) => {
      const step = add("routine_steps", { id: uuid(), routine_id: routine.id, user_id: userId, title, position: p, created_at: when(D(40), 9, p) });
      for (let i = r === 0 ? 0 : 1; i < 10; i++) if (rng() < (r === 0 ? 0.75 : 0.6)) add("routine_checks", { id: uuid(), user_id: userId, step_id: step.id, day: D(i), created_at: when(D(i), 8 + r * 12, p, 3) });
    });
  });

  // ---------------------------------------------------------------- mind
  const NOTES = [null, null, "Good focus after the morning workout.", "A bit tired, early start.", "Stressed about the DBMS deadline.", "Great day. Finished the report.", null];
  for (let i = 24; i >= 0; i--) {
    if (i !== 0 && rng() < 0.12) continue;
    add("mood_logs", { id: uuid(), user_id: userId, day: D(i), mood: Math.max(1, Math.min(5, Math.round(3.6 + between(-1.6, 1.4)))), energy: Math.max(1, Math.min(5, Math.round(3.3 + between(-1.5, 1.5)))), note: pick(NOTES), created_at: when(D(i), 21, 10, 4) });
  }
  const JOURNAL: [string, string][] = [
    ["A calmer week", "This week felt more intentional. Morning routine stuck four days out of five and the study blocks were actually productive. Want to keep the same rhythm."],
    ["Small wins", "Solved the graph problem I had been avoiding. It is amazing how a clear 25-minute block changes the way a hard problem feels."],
    ["Thinking about placements", "Need to start mock interviews soon. Plan: two a week, and spend time on explaining my thinking out loud."],
    ["Rest day", "Skipped the gym and went for a long walk instead. Body needed it. No guilt about it."],
    ["Streaks", "The no-goon streak is the hardest one but the clarity in the mornings is real. Taking it one day at a time."],
    ["Gratitude", "Grateful for friends who push me, a good meal, and a quiet evening to read."],
    ["Review of the month", "Weight is trending down, sleep is steadier, and I am more consistent with studying. Next: protect sleep during exam weeks."],
    ["Bad day, kept going", "Slept badly and felt flat. Did the minimum version of every habit and that was enough."],
    ["Project idea", "Maybe turn the portfolio into a small blog about learning in public. Outline three posts this weekend."],
    ["Evening reflection", "Distractions were the problem today. Tomorrow: phone in another room for the first study block."],
  ];
  JOURNAL.forEach(([title, body], i) => add("journal_entries", { id: uuid(), user_id: userId, day: D(i * 2 + 1), title, body, created_at: when(D(i * 2 + 1), 22, 5), updated_at: when(D(i * 2 + 1), 22, 5) }));

  // ---------------------------------------------------------------- self-care
  const CARE: [string, string, number, string, string | null][] = [
    ["skincare", "Cleanser, moisturizer and SPF", 1, "am", null], ["skincare", "Night cleanse and moisturizer", 1, "pm", "Add retinol twice a week."],
    ["haircare", "Wash hair", 2, "any", null], ["haircare", "Deep conditioning mask", 7, "any", null],
    ["grooming", "Trim nails", 7, "any", null], ["grooming", "Beard trim", 3, "any", null],
  ];
  CARE.forEach(([category, title, every, tod, notes], k) => {
    const item = add("care_items", { id: uuid(), user_id: userId, category, title, every_days: every, time_of_day: tod, notes, archived_at: null, created_at: when(D(40), 9, k) });
    for (let i = 0; i < 30; i += every) {
      const d = i + (every > 1 ? Math.floor(rng() * 2) : 0);
      if (d === 0 && (k === 3 || k === 4)) continue; // a couple still due
      if (d < 30 && (every === 1 ? rng() < 0.85 : true)) add("care_logs", { id: uuid(), user_id: userId, item_id: item.id, day: D(d), created_at: when(D(d), 8 + (tod === "pm" ? 13 : 0), 5, 3) });
    }
  });

  // ---------------------------------------------------------------- XP, in time order (the ledger obeys the same caps)
  type Pay = { at: Date; run: () => void };
  const pays: Pay[] = [
    ...completions.map((c) => ({ at: c.at, run: () => awardXp(env, "habit", { habit_completion_id: c.c.id }, c.at) })),
    ...goalEvents.map((g) => ({ at: g.at, run: () => awardXp(env, "goal", { goal_id: g.g.id }, g.at) })),
    ...workoutEvents.filter((w) => w.w.duration_min >= 10).map((w) => ({ at: w.at, run: () => awardXp(env, "workout", { workout_id: w.w.id }, w.at) })),
    ...focusEvents.filter((f) => f.s.planned_minutes >= 15).map((f) => ({ at: f.at, run: () => awardXp(env, "study", { focus_session_id: f.s.id }, f.at) })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  pays.forEach((p) => p.run());

  // Last week's "Habit week" challenge, already claimed.
  const lastWeek = addDays(mondayOf(T), -7);
  const claim = add("challenge_claims", { id: uuid(), user_id: userId, challenge_key: "week_habits", week_start: lastWeek, created_at: when(addDays(lastWeek, 6), 20, 0) });
  awardXp(env, "challenge", { challenge_claim_id: claim.id }, new Date(claim.created_at));

  // Badges: unlocked now by the real thresholds, then dated across the past weeks so the page reads as a history.
  refreshAchievements(env);
  rows(env, "user_achievements").forEach((u, i) => (u.unlocked_at = when(D(Math.min(40, 2 + ((i * 7) % 38))), 12 + (i % 6))));

  for (const t of Object.keys(db.tables)) if (t !== "profiles") db.tables[t].sort((a, b) => String(a.created_at ?? a.day ?? "").localeCompare(String(b.created_at ?? b.day ?? "")));
  return db;
}
