import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ACHIEVEMENTS, BODY_RULES, CHALLENGES, XP_RULES } from "./rules";

// The demo copies catalogs and rules out of the migrations. These tests read the SQL itself, so the copy cannot silently drift.
const dir = join(__dirname, "../../../../supabase/migrations");
const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => readFileSync(join(dir, f), "utf8")).join("\n");

describe("demo rules match the migrations", () => {
  it("XP rules", () => {
    const found: Record<string, { amount: number; daily_cap: number }> = {};
    for (const stmt of sql.matchAll(/insert into public\.xp_rules \(source, amount, daily_cap\) values ([^;]+);/g)) {
      for (const m of stmt[1].matchAll(/\('(\w+)', (\d+), (\d+)\)/g)) found[m[1]] = { amount: Number(m[2]), daily_cap: Number(m[3]) };
    }
    expect(XP_RULES).toEqual(found);
  });

  it("weekly challenges", () => {
    const block = sql.match(/insert into public\.challenges \([^)]*\) values([^;]+);/)![1];
    const found = [...block.matchAll(/\('(\w+)', '([^']*)', '([^']*)', '(\w+)', (\d+), (\d+)\)/g)].map((m) => ({
      key: m[1], title: m[2], description: m[3], metric: m[4], target: Number(m[5]), sort: Number(m[6]),
    }));
    expect(found.length).toBe(3);
    expect(CHALLENGES.map((c) => ({ ...c }))).toEqual(found);
  });

  it("achievements", () => {
    const block = sql.match(/insert into public\.achievements \([^)]*\) values([^;]+);/)![1];
    const found = [...block.matchAll(/\('(\w+)', '([^']*)', '([^']*)', '(\w+)', (\d+), (\d+)\)/g)].map((m) => ({
      key: m[1], title: m[2], description: m[3], metric: m[4], threshold: Number(m[5]),
    }));
    expect(found.length).toBe(24);
    expect(ACHIEVEMENTS.map((a) => ({ ...a }))).toEqual(found);
  });

  it("BODY LEVEL rules", () => {
    const table = sql.match(/create table public\.body_rules \(([\s\S]*?)\n\);/)![1];
    const defaults = Object.fromEntries([...table.matchAll(/^\s+(\w+) (?:integer|numeric\(\d, \d\)) not null default ([\d.]+)/gm)].map((m) => [m[1], Number(m[2])]));
    expect(BODY_RULES).toEqual(defaults);
  });
});

describe("demo mode is inert when Supabase is configured", () => {
  it("createClient returns the real browser client, never the demo backend", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase/env", () => ({ isSupabaseConfigured: true, SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon" }));
    vi.doMock("@supabase/ssr", () => ({ createBrowserClient: (url: string, key: string) => ({ real: true, url, key }) }));
    const { createClient } = await import("@/lib/supabase/client");
    expect(createClient()).toEqual({ real: true, url: "https://x.supabase.co", key: "anon" });
    vi.doUnmock("@/lib/supabase/env");
    vi.doUnmock("@supabase/ssr");
  });

  it("without credentials createClient returns the demo backend", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase/env", () => ({ isSupabaseConfigured: false, SUPABASE_URL: "", SUPABASE_ANON_KEY: "" }));
    const { createClient } = await import("@/lib/supabase/client");
    const c = createClient();
    expect(typeof c.rpc).toBe("function");
    expect((await c.from("habits").select("*")).error?.code).toBe("42501"); // signed out
    vi.doUnmock("@/lib/supabase/env");
  });
});
