import { addDays, startOfLocalDay, todayInTimeZone } from "@levelup/shared";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export const uuid = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
      });

export const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
export const isNull = (v: unknown): boolean => v === null || v === undefined;

/** The user's local date for an instant. */
export const localDay = (iso: string | Date, tz: string): string => todayInTimeZone(tz, typeof iso === "string" ? new Date(iso) : iso);

/** ISO timestamp for a wall-clock time on a local day. */
export function at(day: string, hour: number, minute: number, tz: string): string {
  return new Date(startOfLocalDay(day, tz).getTime() + (hour * 60 + minute) * 60_000).toISOString();
}

/** Monday of the local week containing `day`. */
export function mondayOf(day: string): string {
  const dow = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}

/** Small deterministic random numbers so the sample data looks the same every time. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const round1 = (x: number) => Math.round((x + Number.EPSILON * Math.abs(x)) * 10) / 10;

export function demoError(message: string, code = "P0001") {
  return { message, code, details: null, hint: null, name: "PostgrestError" };
}
