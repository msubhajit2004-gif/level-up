import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Platform } from "react-native";
import {
  SdkAvailabilityStatus,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  requestPermission,
} from "react-native-health-connect";
import { buildSyncBatch, localDayBounds, syncDays, syncHealthSteps, type DaySteps } from "@levelup/shared";

/**
 * Health Connect is Android-only and needs a development build (it cannot run in Expo Go). Google Fit data shows up here
 * only when Google Fit (or another fitness app) writes it into Health Connect: this app reads Health Connect and nothing else.
 */
export type HealthStatus = "unsupported" | "needs_dev_build" | "unavailable" | "update_required" | "available";

const ENABLED_KEY = "levelup.healthConnect.enabled";
const LAST_ATTEMPT_KEY = "levelup.healthConnect.lastAttempt";
const AUTO_SYNC_MIN_INTERVAL_MS = 15 * 60_000;
const STEPS_READ = { accessType: "read", recordType: "Steps" } as const;

export async function getHealthStatus(): Promise<HealthStatus> {
  if (Platform.OS !== "android") return "unsupported";
  let status: number;
  try {
    status = await getSdkStatus();
  } catch (e) {
    // In Expo Go the native module does not exist and the library throws a "not linked" error.
    if (/linked|native module|rebuilt the app/i.test(e instanceof Error ? e.message : String(e))) return "needs_dev_build";
    throw e;
  }
  if (status === SdkAvailabilityStatus.SDK_AVAILABLE) return "available";
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return "update_required";
  return "unavailable";
}

function grantedSteps(list: readonly object[]): boolean {
  return list.some((p) => (p as { recordType?: string; accessType?: string }).recordType === "Steps" && (p as { accessType?: string }).accessType === "read");
}

export async function hasStepsPermission(): Promise<boolean> {
  if ((await getHealthStatus()) !== "available") return false;
  await initialize();
  return grantedSteps(await getGrantedPermissions());
}

/** Asks Android for permission to read steps. Resolves true only if it was granted. */
export async function connectHealth(): Promise<boolean> {
  if ((await getHealthStatus()) !== "available") return false;
  if (!(await initialize())) return false;
  const granted = grantedSteps(await requestPermission([STEPS_READ]));
  await AsyncStorage.setItem(ENABLED_KEY, granted ? "1" : "0");
  return granted;
}

export async function setAutoSync(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(ENABLED_KEY, enabled ? "1" : "0");
}
export async function isAutoSyncEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(ENABLED_KEY)) === "1";
}

/**
 * One aggregate per local day, with the day's start and end computed from the user's STORED timezone (the same
 * "today" the server uses). Aggregation lets Health Connect de-duplicate overlapping sources such as a phone and a watch;
 * summing raw records here would double count.
 */
export async function readDailySteps(today: string, timeZone: string, count = 30): Promise<DaySteps[]> {
  const days = syncDays(today, count);
  const out: DaySteps[] = [];
  for (let i = 0; i < days.length; i += 6) {
    const chunk = days.slice(i, i + 6);
    const results = await Promise.all(
      chunk.map(async (day) => {
        const { start, end } = localDayBounds(day, timeZone);
        const r = await aggregateRecord({
          recordType: "Steps",
          timeRangeFilter: { operator: "between", startTime: start.toISOString(), endTime: end.toISOString() },
        });
        return { day, steps: Number(r.COUNT_TOTAL ?? 0), hasData: (r.dataOrigins ?? []).length > 0 } satisfies DaySteps;
      }),
    );
    out.push(...results);
  }
  return out;
}

export interface SyncOutcome {
  /** Days written to the server (days without Health Connect data are skipped on purpose). */
  written: number;
  checked: number;
}

export async function syncSteps(supabase: SupabaseClient, today: string, timeZone: string): Promise<SyncOutcome> {
  const results = await readDailySteps(today, timeZone);
  const batch = buildSyncBatch(results);
  const written = await syncHealthSteps(supabase, batch.days, batch.steps);
  return { written, checked: results.length };
}

/** Throttled background sync for when the app returns to the foreground. Returns null when it was skipped. */
export async function autoSyncIfDue(supabase: SupabaseClient, today: string, timeZone: string): Promise<SyncOutcome | null> {
  if (!(await isAutoSyncEnabled())) return null;
  const last = Number(await AsyncStorage.getItem(LAST_ATTEMPT_KEY)) || 0;
  if (Date.now() - last < AUTO_SYNC_MIN_INTERVAL_MS) return null;
  await AsyncStorage.setItem(LAST_ATTEMPT_KEY, String(Date.now()));
  if (!(await hasStepsPermission())) return null;
  return syncSteps(supabase, today, timeZone);
}
