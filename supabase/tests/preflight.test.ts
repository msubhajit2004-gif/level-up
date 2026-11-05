import { spawn } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const PREFLIGHT = join(import.meta.dirname, "preflight.ts");
const MIGRATIONS = join(import.meta.dirname, "..", "migrations");
const sql = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).map((f) => readFileSync(join(MIGRATIONS, f), "utf8")).join("\n");
const TABLES = [...new Set([...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]))];

const jwt = (role: string) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.sig`;

interface Fake {
  missingTables?: string[];
  leakyTables?: string[];
  missingFunctions?: string[];
  leakyFunctions?: string[];
  autoconfirm?: boolean;
}

let server: Server | undefined;
afterEach(() => new Promise<void>((r) => (server ? server.close(() => r()) : r())));

/** A stand-in for the parts of Supabase the preflight talks to. */
async function startFake(f: Fake = {}) {
  const requests: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = req.url ?? "";
      requests.push({ method: req.method ?? "", url, body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null });
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/settings")) return send(200, { external: { email: true }, disable_signup: false, mailer_autoconfirm: f.autoconfirm ?? true });
      const t = /^\/rest\/v1\/([a-z_]+)\?/.exec(url)?.[1];
      if (t) {
        if (f.missingTables?.includes(t)) return send(404, { code: "PGRST205", message: `Could not find the table 'public.${t}'` });
        if (f.leakyTables?.includes(t)) return send(200, []);
        return send(401, { code: "42501", message: `permission denied for table ${t}` });
      }
      const fn = /^\/rest\/v1\/rpc\/([a-z_]+)/.exec(url)?.[1];
      if (fn) {
        if (f.missingFunctions?.includes(fn)) return send(404, { code: "PGRST202", message: `Could not find the function public.${fn}` });
        if (f.leakyFunctions?.includes(fn)) return send(200, null);
        return send(401, { code: "42501", message: `permission denied for function ${fn}` });
      }
      send(404, {});
    });
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", () => r()));
  return { url: `http://127.0.0.1:${(server!.address() as AddressInfo).port}`, requests };
}

function runPreflight(env: Record<string, string>): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [PREFLIGHT], { env: { ...process.env, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", ...env } });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code: code ?? -1, out }));
  });
}

describe("preflight against a healthy project", () => {
  it("passes, checks every table and client function from the migrations, and is read-only", async () => {
    const fake = await startFake();
    const r = await runPreflight({ SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: jwt("anon") });
    expect(r.out).toContain("Preflight passed");
    expect(r.code).toBe(0);
    for (const t of TABLES) expect(fake.requests.some((q) => q.url.startsWith(`/rest/v1/${t}?`)), t).toBe(true);
    expect(TABLES.length).toBeGreaterThanOrEqual(36);
    // Only reads and anonymous function probes: nothing is created or changed.
    expect(fake.requests.every((q) => q.method === "GET" || q.url.startsWith("/rest/v1/rpc/"))).toBe(true);
    expect(r.out).not.toContain(jwt("anon")); // the key is never printed
  });

  it("probes functions with their real parameter names, so a present function is never reported missing", async () => {
    const fake = await startFake();
    await runPreflight({ SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: jwt("anon") });
    const body = (name: string) => fake.requests.find((q) => q.url === `/rest/v1/rpc/${name}`)?.body;
    expect(Object.keys(body("log_weight")!).sort()).toEqual(["p_day", "p_weight_kg"]);
    expect(Object.keys(body("set_body_goal")!).sort()).toEqual(["p_step_kg", "p_target_kg"]); // a defaulted parameter is still named
    expect(Object.keys(body("get_total_xp")!)).toEqual([]);
    expect(Object.keys(body("start_focus_session")!).sort()).toEqual(["p_planned_minutes", "p_subject_id", "p_task_id"]);
    expect(Object.keys(body("sync_health_steps")!).sort()).toEqual(["p_days", "p_steps"]);
    // functions that are internal (not granted to API roles) are not probed
    expect(fake.requests.some((q) => q.url === "/rest/v1/rpc/award_xp")).toBe(false);
  });
});

describe("preflight against a broken project", () => {
  it("reports a missing table, a missing function, anonymous leaks and confirm-email, and exits 1", async () => {
    const fake = await startFake({ missingTables: ["care_logs"], missingFunctions: ["claim_challenge"], leakyTables: ["journal_entries"], leakyFunctions: ["get_total_xp"], autoconfirm: false });
    const r = await runPreflight({ SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: jwt("anon") });
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/MISSING\s+table care_logs/);
    expect(r.out).toMatch(/MISSING\s+function claim_challenge/);
    expect(r.out).toMatch(/SECURITY\s+table journal_entries/);
    expect(r.out).toMatch(/SECURITY\s+function get_total_xp/);
    expect(r.out).toMatch(/Confirm email/);
    expect(r.out).toContain("5 problem(s)");
    expect(r.out).not.toContain("Preflight passed");
  });
});

describe("preflight refuses unsafe input before touching the network", () => {
  it("a service_role key", async () => {
    const fake = await startFake();
    const r = await runPreflight({ SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: jwt("service_role") });
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/service_role/);
    expect(fake.requests).toHaveLength(0);
  });
  it("a secret key, a missing key and a bad URL", async () => {
    const fake = await startFake();
    expect((await runPreflight({ SUPABASE_URL: fake.url, SUPABASE_ANON_KEY: "sb_secret_abc" })).code).toBe(2);
    expect((await runPreflight({ SUPABASE_URL: fake.url })).code).toBe(2);
    expect((await runPreflight({ SUPABASE_URL: "http://abcd.supabase.co", SUPABASE_ANON_KEY: jwt("anon") })).code).toBe(2);
    expect(fake.requests).toHaveLength(0);
  });
  it("an unreachable project gives a clear message instead of a stack trace", async () => {
    const r = await runPreflight({ SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_ANON_KEY: jwt("anon") });
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/Could not reach/);
    expect(r.out).not.toMatch(/at .*\.ts:\d+/);
  });
});
