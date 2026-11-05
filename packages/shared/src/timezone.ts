import { todayISO } from "./dashboard";

/** The device's IANA timezone, or null when the runtime cannot tell us. */
export function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/**
 * Today's date (YYYY-MM-DD) in an IANA timezone. Built from formatToParts so it does not depend on
 * locale formatting quirks. Falls back to the device-local date if the runtime lacks Intl timezone
 * support (the server remains the source of truth for anything that awards XP).
 */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const [y, m, d] = [get("year"), get("month"), get("day")];
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fall through
  }
  return todayISO(now);
}
