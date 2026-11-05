import { BODY_RULES, CHALLENGES, ACHIEVEMENTS, HAS_UPDATED_AT, TABLE_PERMISSIONS, UNIQUE_KEYS, XP_RULES } from "./rules";
import { type Env, dayDiff, nowIso, rows, today, touch } from "./env";
import { loadFoods } from "./foods";
import { demoError, isNull, uuid, clone, type Row } from "./util";

// A small PostgREST look-alike over the demo data. It supports exactly what the app's shared API layer uses, and reproduces the
// database rules a user can hit from the UI (permissions, limits, ranges, uniqueness, snapshots, cascades).

type Op = "select" | "insert" | "update" | "delete";
interface Result {
  data: unknown;
  error: ReturnType<typeof demoError> | null;
  count: number | null;
  status?: number;
}

// ---------------------------------------------------------------- rules copied from the migrations
const DAILY_LIMITS: Record<string, number> = {
  meal_logs: 100,
  meal_photos: 20,
  body_photos: 12,
  dsa_problems: 50,
  water_logs: 100,
  routine_checks: 200,
  mood_logs: 10,
  journal_entries: 20,
  care_logs: 60,
};
const USER_LIMITS: Record<string, [number, string | null]> = {
  habits: [20, "archived_at"],
  goals: [50, "completed_at"],
  subjects: [30, "archived_at"],
  study_tasks: [300, "done_at"],
  placement_tasks: [200, null],
  job_applications: [300, null],
  routines: [10, "archived_at"],
  care_items: [40, "archived_at"],
};
const LIMIT_LABEL: Record<string, string> = { habits: "Active habit", goals: "Active goal" };
/** Tables whose `day` the server keeps within [today - 365, today + 1]. */
const DAY_RANGE = new Set(["meal_logs", "meal_photos", "body_photos", "water_logs", "mood_logs", "journal_entries", "dsa_problems"]);
const UNIQUE: Record<string, string[]> = {
  ...UNIQUE_KEYS,
  weight_logs: ["user_id", "day"],
  body_measurements: ["user_id", "day"],
  sleep_logs: ["user_id", "day"],
  daily_steps: ["user_id", "day"],
  habit_completions: ["habit_id", "day"],
};
const MEALS = ["breakfast", "lunch", "dinner", "snack"];
const DEFAULTS: Record<string, Row> = {
  habits: { archived_at: null },
  goals: { target_date: null, completed_at: null },
  meal_photos: { meal_type: null, caption: null },
  body_photos: { note: null },
  subjects: { archived_at: null },
  study_tasks: { subject_id: null, due_date: null, est_minutes: null, done_at: null },
  dsa_problems: { status: "solved", url: null, minutes: null, notes: null },
  placement_tasks: { due_date: null, done_at: null },
  job_applications: { status: "wishlist", applied_on: null, next_step_on: null, notes: null },
  routines: { period: "custom", archived_at: null },
  routine_steps: { position: 0 },
  mood_logs: { energy: null, note: null },
  journal_entries: { title: null },
  care_items: { every_days: 1, time_of_day: "any", notes: null, archived_at: null },
};
const NO_ID = new Set(["daily_steps", "user_achievements"]);

type Spec = [field: string, kind: "str" | "num" | "enum", a: number | string[], b?: number, nullable?: boolean];
const str = (f: string, min: number, max: number, nullable = false): Spec => [f, "str", min, max, nullable];
const num = (f: string, min: number, max: number, nullable = false): Spec => [f, "num", min, max, nullable];
const oneOf = (f: string, vals: string[], nullable = false): Spec => [f, "enum", vals, undefined, nullable];
const TOPICS = ["arrays", "strings", "linked_list", "stack_queue", "trees", "graphs", "dp", "greedy", "backtracking", "binary_search", "heap", "math", "bit", "other"];
const SPECS: Record<string, Spec[]> = {
  profiles: [str("display_name", 1, 40), num("daily_step_goal", 1000, 100000), num("daily_calorie_goal", 800, 10000, true), num("daily_water_goal_ml", 500, 10000, true), num("height_cm", 100, 250, true), oneOf("sex", ["female", "male"], true), num("birth_year", 1900, 2100, true), oneOf("activity_level", ["sedentary", "light", "moderate", "active", "very_active"], true)],
  habits: [str("title", 1, 80)],
  goals: [str("title", 1, 120)],
  meal_logs: [oneOf("meal_type", MEALS)],
  meal_photos: [oneOf("meal_type", MEALS, true), str("caption", 0, 200, true)],
  body_photos: [oneOf("pose", ["front", "side", "back"]), str("note", 0, 200, true)],
  subjects: [str("name", 1, 60)],
  study_tasks: [str("title", 1, 120), num("est_minutes", 5, 600, true)],
  dsa_problems: [str("title", 1, 120), oneOf("platform", ["leetcode", "codeforces", "hackerrank", "geeksforgeeks", "codechef", "other"]), oneOf("difficulty", ["easy", "medium", "hard"]), oneOf("topic", TOPICS), oneOf("status", ["attempted", "solved", "review"]), num("minutes", 1, 600, true), str("notes", 0, 500, true)],
  placement_tasks: [oneOf("category", ["aptitude", "technical", "dsa", "hr", "resume", "projects", "mock", "company", "other"]), str("title", 1, 120)],
  job_applications: [str("company", 1, 80), str("role", 1, 80), oneOf("status", ["wishlist", "applied", "oa", "interview", "offer", "rejected", "withdrawn"]), str("notes", 0, 500, true)],
  water_logs: [num("ml", 10, 5000)],
  routines: [str("name", 1, 60), oneOf("period", ["morning", "evening", "custom"])],
  routine_steps: [str("title", 1, 80), num("position", 0, 100)],
  mood_logs: [num("mood", 1, 5), num("energy", 1, 5, true), str("note", 0, 280, true)],
  journal_entries: [str("title", 0, 100, true), str("body", 1, 10000)],
  care_items: [oneOf("category", ["skincare", "haircare", "grooming"]), str("title", 1, 80), num("every_days", 1, 90), oneOf("time_of_day", ["am", "pm", "any"]), str("notes", 0, 200, true)],
};

function check(table: string, row: Row): void {
  for (const [field, kind, a, b, nullable] of SPECS[table] ?? []) {
    const v = row[field];
    if (isNull(v)) {
      if (nullable) continue;
      throw demoError(`null value in column "${field}" of relation "${table}" violates not-null constraint`, "23502");
    }
    const bad =
      (kind === "str" && (typeof v !== "string" || v.length < (a as number) || v.length > (b as number))) ||
      (kind === "num" && (typeof v !== "number" || !Number.isFinite(v) || v < (a as number) || v > (b as number))) ||
      (kind === "enum" && !(a as string[]).includes(v));
    if (bad) throw demoError(`new row for relation "${table}" violates check constraint "${table}_${field}_check"`, "23514");
  }
  if (table === "meal_logs" && !(row.grams > 0 && row.grams <= 5000)) throw demoError(`new row for relation "meal_logs" violates check constraint "meal_logs_grams_check"`, "23514");
  if (table === "dsa_problems" && row.url != null && !/^https?:\/\/\S+$/i.test(row.url)) throw demoError(`new row for relation "dsa_problems" violates check constraint "dsa_problems_url_check"`, "23514");
}

// ---------------------------------------------------------------- catalogs
async function getRows(env: Env, table: string): Promise<Row[]> {
  switch (table) {
    case "foods":
      return (await loadFoods()) as unknown as Row[];
    case "xp_rules":
      return Object.entries(XP_RULES).map(([source, v]) => ({ source, ...v }));
    case "challenges":
      return CHALLENGES.map((c) => ({ ...c }));
    case "achievements":
      return ACHIEVEMENTS.map((a, i) => ({ ...a, sort: i + 1 }));
    case "body_rules":
      return [{ id: true, ...BODY_RULES }];
    default:
      return rows(env, table);
  }
}

// ---------------------------------------------------------------- filters
const cmp = (a: unknown, b: unknown): number => (a === b ? 0 : (a as number) < (b as number) ? -1 : 1);

function likeToRegex(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\" && i + 1 < pattern.length) out += pattern[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    else if (c === "%") out += ".*";
    else if (c === "_") out += ".";
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`, "is");
}

type Filter = (r: Row) => boolean;

function operator(op: string, col: string, val: unknown): Filter {
  switch (op) {
    case "eq": return (r) => !isNull(r[col]) && r[col] === val;
    case "neq": return (r) => r[col] !== val;
    case "gt": return (r) => !isNull(r[col]) && cmp(r[col], val) > 0;
    case "gte": return (r) => !isNull(r[col]) && cmp(r[col], val) >= 0;
    case "lt": return (r) => !isNull(r[col]) && cmp(r[col], val) < 0;
    case "lte": return (r) => !isNull(r[col]) && cmp(r[col], val) <= 0;
    case "is": return (r) => (val === null ? isNull(r[col]) : r[col] === val);
    case "in": return (r) => (val as unknown[]).includes(r[col]);
    case "like":
    case "ilike": {
      const re = likeToRegex(String(val));
      return (r) => typeof r[col] === "string" && re.test(r[col]);
    }
    default:
      throw demoError(`unsupported filter operator "${op}"`, "PGRST100");
  }
}

// ---------------------------------------------------------------- the query builder
export class DemoQuery implements PromiseLike<Result> {
  private op: Op | "upsert" = "select";
  private cols = "*";
  private wantCount = false;
  private head = false;
  private returning = false;
  private filters: Filter[] = [];
  private orders: { col: string; asc: boolean; nullsFirst: boolean }[] = [];
  private lim: number | null = null;
  private span: [number, number] | null = null;
  private payload: Row | Row[] | null = null;
  private shape: "many" | "single" | "maybe" = "many";
  private ignoreDup = false;
  private conflict: string[] | null = null;

  constructor(
    private getEnv: () => Env | null,
    private table: string,
  ) {}

  select(cols = "*", opts: { count?: string; head?: boolean } = {}) {
    if (this.op === "select") {
      this.cols = cols;
      this.wantCount = !!opts.count;
      this.head = !!opts.head;
    } else {
      this.returning = true;
      this.cols = cols;
    }
    return this;
  }
  insert(values: Row | Row[]) { this.op = "insert"; this.payload = values; return this; }
  upsert(values: Row | Row[], opts: { onConflict?: string; ignoreDuplicates?: boolean } = {}) {
    this.op = "upsert";
    this.payload = values;
    this.ignoreDup = !!opts.ignoreDuplicates;
    this.conflict = opts.onConflict ? opts.onConflict.split(",").map((s) => s.trim()) : null;
    return this;
  }
  update(values: Row) { this.op = "update"; this.payload = values; return this; }
  delete() { this.op = "delete"; return this; }

  private f(op: string, col: string, val: unknown) { this.filters.push(operator(op, col, val)); return this; }
  eq(c: string, v: unknown) { return this.f("eq", c, v); }
  neq(c: string, v: unknown) { return this.f("neq", c, v); }
  gt(c: string, v: unknown) { return this.f("gt", c, v); }
  gte(c: string, v: unknown) { return this.f("gte", c, v); }
  lt(c: string, v: unknown) { return this.f("lt", c, v); }
  lte(c: string, v: unknown) { return this.f("lte", c, v); }
  is(c: string, v: unknown) { return this.f("is", c, v); }
  in(c: string, v: unknown[]) { return this.f("in", c, v); }
  like(c: string, v: string) { return this.f("like", c, v); }
  ilike(c: string, v: string) { return this.f("ilike", c, v); }
  not(c: string, op: string, v: unknown) {
    const inner = operator(op, c, v);
    this.filters.push((r) => !inner(r));
    return this;
  }
  order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    const asc = o.ascending ?? true;
    this.orders.push({ col, asc, nullsFirst: o.nullsFirst ?? !asc });
    return this;
  }
  limit(n: number) { this.lim = n; return this; }
  range(from: number, to: number) { this.span = [from, to]; return this; }
  single() { this.shape = "single"; return this; }
  maybeSingle() { this.shape = "maybe"; return this; }

  then<A = Result, B = never>(onF?: ((v: Result) => A | PromiseLike<A>) | null, onR?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(onF, onR);
  }

  private async run(): Promise<Result> {
    try {
      return await this.exec();
    } catch (e) {
      if (e && typeof e === "object" && "code" in e && "message" in e) return { data: null, error: e as Result["error"], count: null };
      throw e;
    }
  }

  private async exec(): Promise<Result> {
    const env = this.getEnv();
    if (!env) throw demoError(`permission denied for table ${this.table}`, "42501");
    const table = this.table;
    const op: Op = this.op === "upsert" ? "insert" : this.op;
    if (!(TABLE_PERMISSIONS[table] ?? []).includes(op)) throw demoError(`permission denied for table ${table}`, "42501");
    const all = await getRows(env, table);

    let affected: Row[];
    if (this.op === "select") affected = all.filter((r) => this.filters.every((fn) => fn(r)));
    else if (this.op === "insert" || this.op === "upsert") affected = await this.write(env, all);
    else if (this.op === "update") affected = await this.update_(env, all);
    else affected = await this.delete_(env, all);

    if (this.op !== "select" && !this.returning) return { data: null, error: null, count: null };

    // order → count → paginate → project
    const sorted = affected.slice();
    for (let i = this.orders.length - 1; i >= 0; i--) {
      const { col, asc, nullsFirst } = this.orders[i];
      sorted.sort((a, b) => {
        const x = a[col], y = b[col];
        if (isNull(x) || isNull(y)) return isNull(x) && isNull(y) ? 0 : isNull(x) === nullsFirst ? -1 : 1;
        return asc ? cmp(x, y) : cmp(y, x);
      });
    }
    const count = this.wantCount ? sorted.length : null;
    let page = sorted;
    if (this.span) page = sorted.slice(this.span[0], this.span[1] + 1);
    else if (this.lim !== null) page = sorted.slice(0, this.lim);
    if (this.head) return { data: null, error: null, count };

    const data = await Promise.all(page.map((r) => this.project(env, r)));
    if (this.shape === "single" || this.shape === "maybe") {
      if (data.length === 1) return { data: data[0], error: null, count };
      if (data.length === 0 && this.shape === "maybe") return { data: null, error: null, count };
      throw demoError("JSON object requested, multiple (or no) rows returned", "PGRST116");
    }
    return { data, error: null, count };
  }

  private async project(env: Env, row: Row): Promise<Row> {
    if (this.cols.trim() === "*") return clone(row);
    const out: Row = {};
    for (const raw of this.cols.split(/,(?![^(]*\))/)) {
      const token = raw.trim();
      if (!token) continue;
      if (token === "*") Object.assign(out, clone(row));
      else if (token.startsWith("foods(")) {
        const foods = await loadFoods();
        const f = foods.find((x) => x.fdc_id === row.food_id);
        out.foods = f ? { description: f.description } : null;
      } else out[token] = clone(row[token]);
    }
    return out;
  }

  // -------------------------------------------------------------- writes
  private async write(env: Env, all: Row[]): Promise<Row[]> {
    const table = this.table;
    const list = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
    const out: Row[] = [];
    const before = all.length;
    try {
      for (const input of list) {
        const keys = this.conflict ?? UNIQUE[table];
        const dup = keys ? all.find((r) => keys.every((k) => r[k] === (k === "user_id" ? input[k] ?? env.userId : input[k]))) : undefined;
        if (dup && this.op === "upsert") {
          if (this.ignoreDup) continue;
          Object.assign(dup, input);
          out.push(dup);
          continue;
        }
        const row = await this.prepare(env, input, all);
        all.push(row);
        out.push(row);
      }
    } catch (e) {
      all.length = before;
      throw e;
    }
    touch(env);
    return out;
  }

  private async prepare(env: Env, input: Row, all: Row[]): Promise<Row> {
    const table = this.table;
    const now = nowIso(env);
    const row: Row = { ...(DEFAULTS[table] ?? {}), ...input };
    if (!NO_ID.has(table) && isNull(row.id)) row.id = uuid();
    if (!("created_at" in row) && table !== "daily_steps") row.created_at = now;
    if (HAS_UPDATED_AT.has(table)) row.updated_at = now;

    if (table !== "profiles") {
      if (isNull(row.user_id)) row.user_id = env.userId;
      if (row.user_id !== env.userId) throw demoError(`new row violates row-level security policy for table "${table}"`, "42501");
    }
    if (table === "meal_logs") {
      row.meal_type ??= null;
      await this.snapshot(row);
    }
    check(table, row);

    if (row.day !== undefined) {
      const t = today(env);
      if (DAY_RANGE.has(table) && (dayDiff(t, row.day) > 1 || dayDiff(t, row.day) < -365)) throw demoError("date is out of range", "22008");
      const cap = DAILY_LIMITS[table];
      if (cap && all.filter((r) => r.user_id === env.userId && r.day === row.day).length >= cap) throw demoError(`daily limit of ${cap} entries reached`, "23514");
    }
    const lim = USER_LIMITS[table];
    if (lim && all.filter((r) => r.user_id === env.userId && (!lim[1] || isNull(r[lim[1]]))).length >= lim[0] && (!lim[1] || isNull(row[lim[1]]))) {
      throw demoError(`${LIMIT_LABEL[table] ?? "Limit"} limit (${lim[0]}) reached`, "23514");
    }
    if (table === "routine_steps" && all.filter((r) => r.routine_id === row.routine_id).length >= 20) throw demoError("a routine can have at most 20 steps", "23514");

    // Foreign keys the UI can plausibly break.
    const fk: Record<string, [string, string]> = { routine_steps: ["routine_id", "routines"], routine_checks: ["step_id", "routine_steps"], care_logs: ["item_id", "care_items"] };
    if (fk[table] && !rows(env, fk[table][1]).some((r) => r.id === row[fk[table][0]])) throw demoError(`insert on table "${table}" violates foreign key constraint`, "23503");

    const keys = UNIQUE[table];
    if (keys && all.some((r) => keys.every((k) => r[k] === row[k]))) throw demoError(`duplicate key value violates unique constraint "${table}_${keys.join("_")}_key"`, "23505");

    if (table === "meal_photos" || table === "body_photos") {
      const path = String(row.storage_path ?? "");
      const folder = table === "meal_photos" ? "meals" : "body";
      if (!new RegExp(`^${env.userId}/${folder}/[A-Za-z0-9._-]+$`).test(path)) throw demoError(`new row for relation "${table}" violates check constraint "${table}_path_own_folder"`, "23514");
    }
    return row;
  }

  /** The meal trigger: nutrition always comes from the food entry, never from the client. */
  private async snapshot(row: Row): Promise<void> {
    const foods = await loadFoods();
    const f = foods.find((x) => x.fdc_id === row.food_id);
    if (!f) throw demoError("unknown food", "23503");
    const r1 = (x: number) => Math.round(x * 10) / 10;
    row.kcal = r1((f.kcal_100g * row.grams) / 100);
    row.protein_g = r1((f.protein_100g * row.grams) / 100);
    row.carbs_g = r1((f.carbs_100g * row.grams) / 100);
    row.fat_g = r1((f.fat_100g * row.grams) / 100);
  }

  private async update_(env: Env, all: Row[]): Promise<Row[]> {
    const table = this.table;
    const patch = this.payload as Row;
    const targets = all.filter((r) => this.filters.every((fn) => fn(r)));
    const originals = targets.map((t) => clone(t));
    try {
      for (const row of targets) {
        if ("user_id" in patch && patch.user_id !== row.user_id) throw demoError(`new row violates row-level security policy for table "${table}"`, "42501");
        Object.assign(row, patch);
        if (HAS_UPDATED_AT.has(table)) row.updated_at = nowIso(env);
        if (table === "meal_logs") await this.snapshot(row);
        check(table, row);
      }
    } catch (e) {
      targets.forEach((t, i) => Object.assign(t, originals[i]));
      throw e;
    }
    touch(env);
    return targets;
  }

  private async delete_(env: Env, all: Row[]): Promise<Row[]> {
    const table = this.table;
    const doomed = all.filter((r) => this.filters.every((fn) => fn(r)));
    if (doomed.length === 0) return [];
    const ids = new Set(doomed.map((r) => r.id));
    const kept = all.filter((r) => !ids.has(r.id));
    all.length = 0;
    all.push(...kept);

    // Cascades the database performs.
    const drop = (t: string, pred: (r: Row) => boolean) => {
      const list = rows(env, t);
      const left = list.filter((r) => !pred(r));
      list.length = 0;
      list.push(...left);
    };
    if (table === "routines") {
      const steps = rows(env, "routine_steps").filter((s) => ids.has(s.routine_id)).map((s) => s.id);
      drop("routine_steps", (s) => ids.has(s.routine_id));
      drop("routine_checks", (c) => steps.includes(c.step_id));
    }
    if (table === "routine_steps") drop("routine_checks", (c) => ids.has(c.step_id));
    if (table === "care_items") drop("care_logs", (l) => ids.has(l.item_id));
    if (table === "goals") rows(env, "xp_events").forEach((e) => ids.has(e.goal_id) && (e.goal_id = null)); // a deleted goal keeps its XP
    if (table === "study_tasks") rows(env, "focus_sessions").forEach((s) => ids.has(s.task_id) && (s.task_id = null));
    touch(env);
    return doomed;
  }
}
