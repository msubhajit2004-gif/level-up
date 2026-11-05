import { isValidISODate } from "./dates";
import type { WorkoutKind } from "./types";

export interface FieldError {
  field: string;
  message: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): string | null {
  if (!email.trim()) return "Email is required";
  if (!EMAIL_RE.test(email.trim())) return "Enter a valid email address";
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return "Password is required";
  if (password.length < 8) return "Password must be at least 8 characters";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password))
    return "Password must include a letter and a number";
  return null;
}

export function validateDisplayName(name: string): string | null {
  const n = name.trim();
  if (!n) return "Display name is required";
  if (n.length > 40) return "Display name must be 40 characters or fewer";
  return null;
}

export function validateHabitTitle(title: string): string | null {
  const t = title.trim();
  if (!t) return "Habit name is required";
  if (t.length > 80) return "Habit name must be 80 characters or fewer";
  return null;
}

export function validateGoalTitle(title: string): string | null {
  const t = title.trim();
  if (!t) return "Goal title is required";
  if (t.length > 120) return "Goal title must be 120 characters or fewer";
  return null;
}

/** Empty is allowed (no target date). Otherwise must be a real YYYY-MM-DD date. */
export function validateTargetDate(value: string): string | null {
  if (!value.trim()) return null;
  return isValidISODate(value.trim()) ? null : "Use the format YYYY-MM-DD";
}

export function validateSignUp(input: {
  email: string;
  password: string;
  displayName: string;
}): FieldError[] {
  const errors: FieldError[] = [];
  const checks: [string, string | null][] = [
    ["displayName", validateDisplayName(input.displayName)],
    ["email", validateEmail(input.email)],
    ["password", validatePassword(input.password)],
  ];
  for (const [field, message] of checks) if (message) errors.push({ field, message });
  return errors;
}

export function validateSignIn(input: { email: string; password: string }): FieldError[] {
  const errors: FieldError[] = [];
  const e = validateEmail(input.email);
  if (e) errors.push({ field: "email", message: e });
  if (!input.password) errors.push({ field: "password", message: "Password is required" });
  return errors;
}

// ---- Phase 3: fitness + nutrition (mirror the database CHECK constraints; the database is the authority)

const parseNumber = (raw: string): number => (raw.trim() === "" ? NaN : Number(raw.replace(",", ".")));

export function validateWeightKg(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter your weight in kg" };
  if (n < 20 || n > 500) return { value: null, error: "Weight must be between 20 and 500 kg" };
  return { value: Math.round(n * 100) / 100, error: null };
}

/** Optional field: empty is valid (value null). */
export function validateMeasurementCm(raw: string): { value: number | null; error: string | null } {
  if (raw.trim() === "") return { value: null, error: null };
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter a number in cm" };
  if (n < 5 || n > 300) return { value: null, error: "Must be between 5 and 300 cm" };
  return { value: Math.round(n * 10) / 10, error: null };
}

export function validateGrams(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter an amount in grams" };
  if (n <= 0 || n > 5000) return { value: null, error: "Amount must be between 0.1 and 5000 g" };
  return { value: Math.round(n * 10) / 10, error: null };
}

export function validateCalorieGoal(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isInteger(n)) return { value: null, error: "Enter a whole number of kcal" };
  if (n < 800 || n > 10000) return { value: null, error: "Goal must be between 800 and 10,000 kcal" };
  return { value: n, error: null };
}

export const WORKOUT_KINDS: readonly WorkoutKind[] = ["strength", "cardio", "sport", "flexibility", "other"];

export function validateWorkout(input: { title: string; duration: string; notes: string }): {
  value: { title: string; duration_min: number; notes: string | null } | null;
  errors: FieldError[];
} {
  const errors: FieldError[] = [];
  const title = input.title.trim();
  if (!title) errors.push({ field: "title", message: "Give the workout a name" });
  else if (title.length > 80) errors.push({ field: "title", message: "Name must be 80 characters or fewer" });
  const d = parseNumber(input.duration);
  if (!Number.isInteger(d) || d < 1 || d > 600) errors.push({ field: "duration", message: "Duration must be 1 to 600 whole minutes" });
  if (input.notes.trim().length > 500) errors.push({ field: "notes", message: "Notes must be 500 characters or fewer" });
  if (errors.length) return { value: null, errors };
  return { value: { title, duration_min: d, notes: input.notes.trim() || null }, errors };
}

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"];

export function validatePhoto(contentType: string, bytes: number): string | null {
  if (!PHOTO_TYPES.includes(contentType.toLowerCase())) return "Use a JPEG, PNG, WebP or HEIC image";
  if (bytes <= 0) return "That file is empty";
  if (bytes > MAX_PHOTO_BYTES) return "Image must be 10 MB or smaller";
  return null;
}

// ---- Phase 4: BODY VISION inputs (the database remains the authority)

export function validateHeightCm(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter your height in cm" };
  if (n < 100 || n > 250) return { value: null, error: "Height must be between 100 and 250 cm" };
  return { value: Math.round(n * 10) / 10, error: null };
}

export function validateBirthYear(raw: string, thisYear: number): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isInteger(n)) return { value: null, error: "Enter a 4-digit year" };
  if (n < thisYear - 110 || n > thisYear) return { value: null, error: "That year does not look right" };
  return { value: n, error: null };
}

export function validateTargetWeightKg(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter a target weight in kg" };
  if (n < 40 || n > 300) return { value: null, error: "Target must be between 40 and 300 kg" };
  return { value: Math.round(n * 100) / 100, error: null };
}

export function validateStepKg(raw: string, min = 0.5, max = 5): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { value: null, error: "Enter a step in kg" };
  if (n < min || n > max) return { value: null, error: `Step must be between ${min} and ${max} kg` };
  return { value: Math.round(n * 10) / 10, error: null };
}

export function validateWeeklyLossKg(raw: string): { value: number | null; error: string | null } {
  const n = parseNumber(raw);
  if (!Number.isFinite(n) || n <= 0) return { value: null, error: "Enter a weekly loss above 0" };
  if (n > 2) return { value: null, error: "That is more than this app will plan for" };
  return { value: Math.round(n * 100) / 100, error: null };
}

// ---- Phase 5 (mirror the database CHECK constraints)

export function validateRequiredText(label: string, value: string, max: number): string | null {
  const t = value.trim();
  if (!t) return `${label} is required`;
  if (t.length > max) return `${label} must be ${max} characters or fewer`;
  return null;
}

export function validateOptionalText(label: string, value: string, max: number): string | null {
  return value.trim().length > max ? `${label} must be ${max} characters or fewer` : null;
}

/** Empty is allowed (value null); otherwise a whole number within [min, max]. */
export function validateOptionalInt(label: string, raw: string, min: number, max: number): { value: number | null; error: string | null } {
  if (raw.trim() === "") return { value: null, error: null };
  const n = parseNumber(raw);
  if (!Number.isInteger(n) || n < min || n > max) return { value: null, error: `${label} must be a whole number from ${min} to ${max}` };
  return { value: n, error: null };
}

export function validateRequiredInt(label: string, raw: string, min: number, max: number): { value: number | null; error: string | null } {
  if (raw.trim() === "") return { value: null, error: `${label} is required` };
  return validateOptionalInt(label, raw, min, max);
}

/** Optional link: only http(s), no spaces, at most 300 characters. */
export function validateHttpUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (t.length > 300) return "Link must be 300 characters or fewer";
  return /^https?:\/\/[^\s]+$/i.test(t) ? null : "Use a link starting with http:// or https://";
}

export function validateWaterMl(raw: string): { value: number | null; error: string | null } {
  return validateRequiredInt("Amount", raw, 10, 5000);
}

export function validateWaterGoalMl(raw: string): { value: number | null; error: string | null } {
  return validateRequiredInt("Goal", raw, 500, 10000);
}
