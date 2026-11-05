import { todayInTimeZone } from "@levelup/shared";
import { type UserDb, persist } from "./db";
import type { Row } from "./util";

/** What every demo operation runs against: one signed-in demo user and their private in-browser data. */
export interface Env {
  userId: string;
  db: UserDb;
  now: () => Date;
}

export const rows = (env: Env, table: string): Row[] => (env.db.tables[table] ??= []);
export const profile = (env: Env): Row => rows(env, "profiles").find((p) => p.id === env.userId) ?? {};
export const userTz = (env: Env): string => (profile(env).timezone as string) || "UTC";
export const today = (env: Env): string => todayInTimeZone(userTz(env), env.now());
export const touch = (env: Env): void => persist(env.userId);
export const nowIso = (env: Env): string => env.now().toISOString();

/** Whole days from `a` to `b` (both YYYY-MM-DD). */
export const dayDiff = (a: string, b: string): number => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
