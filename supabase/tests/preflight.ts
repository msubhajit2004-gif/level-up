/**
 * Preflight for `npm run test:live`. Uses ONLY the public anon key and read-only probes; it creates nothing.
 *   SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=... npm run preflight
 *
 * It reads the migration files to learn which tables and client functions must exist, so it cannot drift from them, then asks
 * the real project. "Present" is detected by the project REFUSING the anonymous probe (permission denied) rather than saying
 * the object does not exist; an anonymous probe that SUCCEEDS is a security failure and is reported as one.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkAnonKey, checkProjectUrl } from "./keycheck.ts";

const URL_ = (process.env.SUPABASE_URL ?? "").trim().replace(/\/$/, "");
const KEY = (process.env.SUPABASE_ANON_KEY ?? "").trim();

const fail = (msg: string): never => {
  console.error(`\nPREFLIGHT STOPPED: ${msg}`);
  process.exit(2);
};

const urlOk = checkProjectUrl(URL_);
if (!urlOk.ok) fail(urlOk.reason);
const keyOk = checkAnonKey(KEY);
if (!keyOk.ok) fail(keyOk.reason);
console.log(`Project: ${URL_}\nKey:     ${keyOk.ok ? keyOk.kind : ""} (the full key is never printed)\n`);

// ---- what the migrations say must exist
const dir = join(import.meta.dirname, "..", "migrations");
const files = readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
const sql = files.map((f) => readFileSync(join(dir, f), "utf8")).join("\n");

const tables = [...new Set([...sql.matchAll(/create table public\.(\w+)/g)].map((m) => m[1]))];

/** Client-callable functions = the ones granted to `authenticated`. The LAST definition of a name wins (some are replaced). */
function clientFunctions(): { name: string; params: string[] }[] {
  const granted = new Set([...sql.matchAll(/grant execute on function public\.(\w+)\(/g)].map((m) => m[1]));
  const out: { name: string; params: string[] }[] = [];
  for (const name of granted) {
    const defs = [...sql.matchAll(new RegExp(`create or replace function public\\.${name}\\(([^]*?)\\)\\s*(?:returns|language)`, "g"))];
    const header = defs.length ? defs[defs.length - 1][1] : "";
    const params: string[] = [];
    let depth = 0;
    let cur = "";
    for (const ch of header) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        params.push(cur);
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) params.push(cur);
    out.push({ name, params: params.map((p) => p.trim().split(/\s+/)[0]).filter(Boolean) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function probe(path: string, init: RequestInit = {}): Promise<{ status: number; code: string; message: string }> {
  const res = await fetch(`${URL_}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  let code = "";
  let message = "";
  try {
    const j = JSON.parse(text) as { code?: string; message?: string };
    code = String(j.code ?? "");
    message = String(j.message ?? "");
  } catch {
    message = text.slice(0, 120);
  }
  return { status: res.status, code, message };
}

type Row = { what: string; verdict: "ok" | "MISSING" | "SECURITY" | "UNEXPECTED"; detail: string };
const rows: Row[] = [];
const denied = (p: { status: number; code: string; message: string }) => p.code === "42501" || /permission denied/i.test(p.message) || p.status === 401 || p.status === 403;

async function main() {
  // 1. reachability + auth settings
  let settings: { mailer_autoconfirm?: boolean; disable_signup?: boolean; external?: { email?: boolean } };
  try {
    const res = await fetch(`${URL_}/auth/v1/settings`, { headers: { apikey: KEY }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) fail(`Could not read auth settings (HTTP ${res.status}). Check the project URL and that the key belongs to this project.`);
    settings = (await res.json()) as typeof settings;
  } catch (e) {
    return fail(`Could not reach ${URL_}: ${e instanceof Error ? e.message : String(e)}`);
  }
  rows.push({ what: "Email sign-in enabled", verdict: settings.external?.email === false ? "UNEXPECTED" : "ok", detail: String(settings.external?.email) });
  rows.push({ what: "Sign-ups allowed", verdict: settings.disable_signup ? "UNEXPECTED" : "ok", detail: settings.disable_signup ? "sign-ups are disabled: the live tests cannot create users" : "yes" });
  rows.push({
    what: 'Email confirmation is OFF ("Confirm email" disabled)',
    verdict: settings.mailer_autoconfirm ? "ok" : "UNEXPECTED",
    detail: settings.mailer_autoconfirm ? "auto-confirm is on" : 'turn "Confirm email" OFF in Authentication > Sign In / Providers > Email, or sign-up returns no session',
  });

  // 2. every table the migrations create exists and refuses anonymous reads
  for (const t of tables) {
    const p = await probe(`/rest/v1/${t}?select=*&limit=0`);
    if (p.status === 404 || p.code === "PGRST205") rows.push({ what: `table ${t}`, verdict: "MISSING", detail: "not found (migration not applied, or run `notify pgrst, 'reload schema';`)" });
    else if (denied(p)) rows.push({ what: `table ${t}`, verdict: "ok", detail: "exists, anonymous access refused" });
    else if (p.status >= 200 && p.status < 300) rows.push({ what: `table ${t}`, verdict: "SECURITY", detail: `anonymous read was ALLOWED (HTTP ${p.status})` });
    else rows.push({ what: `table ${t}`, verdict: "UNEXPECTED", detail: `HTTP ${p.status} ${p.code} ${p.message}` });
  }

  // 3. every client function exists and refuses anonymous calls
  for (const f of clientFunctions()) {
    const body = Object.fromEntries(f.params.map((n) => [n, null]));
    const p = await probe(`/rest/v1/rpc/${f.name}`, { method: "POST", body: JSON.stringify(body) });
    if (p.status === 404 || p.code === "PGRST202") rows.push({ what: `function ${f.name}`, verdict: "MISSING", detail: "not found (migration not applied, or run `notify pgrst, 'reload schema';`)" });
    else if (denied(p)) rows.push({ what: `function ${f.name}`, verdict: "ok", detail: "exists, anonymous call refused" });
    else if (p.status >= 200 && p.status < 300) rows.push({ what: `function ${f.name}`, verdict: "SECURITY", detail: `anonymous call was ALLOWED (HTTP ${p.status})` });
    else rows.push({ what: `function ${f.name}`, verdict: "UNEXPECTED", detail: `HTTP ${p.status} ${p.code} ${p.message}` });
  }

  // 4. report
  const bad = rows.filter((r) => r.verdict !== "ok");
  for (const r of rows) console.log(`${r.verdict === "ok" ? "  ok       " : `  ${r.verdict.padEnd(10)}`}${r.what}${r.verdict === "ok" ? "" : `  -> ${r.detail}`}`);
  console.log(`\n${rows.length - bad.length} of ${rows.length} checks passed (${tables.length} tables, ${clientFunctions().length} functions, 3 auth settings).`);
  console.log("Not checkable with the anon key (the live tests cover these): the food import count, the private storage bucket, signed URLs, and real user flows.");
  if (bad.length) {
    console.log(`\n${bad.length} problem(s). Fix them before running the live tests:`);
    for (const r of bad) console.log(`  - ${r.what}: ${r.detail}`);
    // Set the exit code and let the event loop drain. Calling process.exit() while fetch connections are still closing can
    // abort Node on Windows (exit code 0xC0000409) instead of returning 1, and it did so intermittently under CPU load.
    process.exitCode = 1;
    return;
  }
  console.log("\nPreflight passed. You can run: npm run test:live");
}

void main();
