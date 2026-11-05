import { describe, expect, it } from "vitest";
import { checkAnonKey, checkProjectUrl } from "./keycheck";

const jwt = (payload: object) => `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;

describe("the live tests refuse anything but a public key", () => {
  it("accepts the anon JWT and the publishable key", () => {
    expect(checkAnonKey(jwt({ role: "anon", iss: "supabase" }))).toEqual({ ok: true, kind: "anon JWT" });
    expect(checkAnonKey("sb_publishable_abc123")).toEqual({ ok: true, kind: "publishable key" });
    expect(checkAnonKey(`  ${jwt({ role: "anon" })}  `).ok).toBe(true);
  });

  it("refuses the service_role JWT and secret keys, naming the problem", () => {
    const sr = checkAnonKey(jwt({ role: "service_role" }));
    expect(sr.ok).toBe(false);
    expect(!sr.ok && sr.reason).toMatch(/service_role/);
    const secret = checkAnonKey("sb_secret_abc123");
    expect(secret.ok).toBe(false);
    expect(!secret.ok && secret.reason).toMatch(/SECRET/);
  });

  it("refuses other roles, garbage and empty input", () => {
    expect(checkAnonKey(jwt({ role: "authenticated" })).ok).toBe(false);
    for (const bad of ["", "   ", "not-a-key", "a.b.c", "eyJ.eyJ.x"]) expect(checkAnonKey(bad).ok, bad).toBe(false);
  });

  it("checks the project URL", () => {
    expect(checkProjectUrl("https://abcd.supabase.co").ok).toBe(true);
    expect(checkProjectUrl("http://localhost:54321").ok).toBe(true);
    for (const bad of ["http://abcd.supabase.co", "https://abcd.supabase.co/rest/v1", "abcd.supabase.co", ""]) expect(checkProjectUrl(bad).ok, bad).toBe(false);
  });
});
