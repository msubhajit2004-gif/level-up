/**
 * One date/number style for every page. Days arrive as "YYYY-MM-DD" and are formatted without going through a timezone
 * conversion (new Date("2026-11-04") would be read as UTC and can show the previous day west of Greenwich).
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-04" -> "Nov 4" (or "Nov 4, 2026" with the year). Anything that is not a valid day is returned unchanged. */
export function fmtDay(day: string | null | undefined, withYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  if (!m) return day ?? "";
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return day ?? "";
  return `${month} ${Number(m[3])}${withYear ? `, ${m[1]}` : ""}`;
}

/** A full timestamp (ISO) shown as a calendar date in the same style: "Oct 7, 2026". */
export function fmtStamp(iso: string | null | undefined, withYear = true): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDay(iso, withYear); // a bare day: avoid a timezone shift
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${withYear ? `, ${d.getFullYear()}` : ""}`;
}

/** Grouped integer or fixed-precision number, e.g. 4,370 or 79.1. */
export function fmtNum(n: number, maxDigits = 0): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: maxDigits });
}

/** Signed change, e.g. "-3.3 kg" / "+0.4 kg"; zero reads "no change". */
export function fmtDelta(n: number, unit: string, maxDigits = 1): string {
  const r = Math.round(n * 10 ** maxDigits) / 10 ** maxDigits;
  if (r === 0) return "no change";
  return `${r > 0 ? "+" : "−"}${fmtNum(Math.abs(r), maxDigits)} ${unit}`;
}
