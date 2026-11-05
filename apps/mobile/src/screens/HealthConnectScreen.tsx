import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Platform, ScrollView, Text, View } from "react-native";
import { openHealthConnectSettings } from "react-native-health-connect";
import { fetchRecentSteps, fetchTimezone, fetchToday } from "@levelup/shared";
import { Button, GlassCard, PageTitle } from "../components/ui";
import { useAction, useDashboard } from "../lib/hooks";
import { connectHealth, getHealthStatus, hasStepsPermission, isAutoSyncEnabled, setAutoSync, syncSteps, type HealthStatus, type SyncOutcome } from "../lib/health";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

const STATUS_TEXT: Record<HealthStatus, string> = {
  unsupported: "Health Connect is only available on Android.",
  needs_dev_build: "Health Connect needs a development build of this app (npm run android). It cannot run inside Expo Go.",
  unavailable: "Health Connect is not installed or not supported on this device. On Android 13 and below, install it from Google Play.",
  update_required: "Health Connect needs an update. Update it from Google Play, then come back.",
  available: "Health Connect is available on this device.",
};

export function HealthConnectScreen({ userId }: { userId: string }) {
  const toast = useToastStore((s) => s.push);
  const dash = useDashboard(userId);
  const recent = useQuery({
    queryKey: ["steps30", userId, "hc"],
    queryFn: async () => fetchRecentSteps(supabase, userId, await fetchToday(supabase, userId), 30),
  });
  const [status, setStatus] = useState<HealthStatus | null>(null);
  const [granted, setGranted] = useState(false);
  const [auto, setAuto] = useState(false);

  async function refreshLocal() {
    const s = await getHealthStatus();
    setStatus(s);
    setGranted(s === "available" ? await hasStepsPermission() : false);
    setAuto(await isAutoSyncEnabled());
  }
  useEffect(() => {
    refreshLocal().catch((e) => toast("error", e instanceof Error ? e.message : "Could not check Health Connect"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = useAction<void, boolean>(() => connectHealth(), (ok) => {
    void refreshLocal();
    return ok ? "Connected. Steps will sync when you open the app" : { kind: "info" as const, message: "Permission was not granted" };
  });
  const sync = useAction<void, SyncOutcome>(
    async () => {
      const [today, tz] = await Promise.all([fetchToday(supabase, userId), fetchTimezone(supabase, userId)]);
      return syncSteps(supabase, today, tz);
    },
    (r) => (r.written > 0 ? `Synced ${r.written} day${r.written === 1 ? "" : "s"} of steps` : { kind: "info" as const, message: "Nothing to sync: Health Connect has no step data for these days" }),
  );

  const lastSync = dash.data?.profile?.health_synced_at;
  const rows = recent.data ?? [];
  const hcRows = rows.filter((r) => r.source === "health_connect").length;

  return (
    <ScrollView contentContainerClassName="p-5 pb-24">
      <PageTitle title="Steps sync" subtitle="Bring your daily steps in from Health Connect instead of typing them." />

      <GlassCard title="Status">
        <Text className="text-sm text-white">{status ? STATUS_TEXT[status] : "Checking…"}</Text>
        {status === "available" && (
          <Text className="mt-2 text-sm text-white/60">{granted ? "Permission to read steps: granted." : "Permission to read steps: not granted yet."}</Text>
        )}
        {Platform.OS === "android" && status === "available" && (
          <View className="mt-4">
            {!granted ? (
              <Button label="Connect Health Connect" onPress={() => connect.mutate()} disabled={connect.isPending} />
            ) : (
              <View>
                <Button label={sync.isPending ? "Syncing…" : "Sync the last 30 days now"} onPress={() => sync.mutate()} disabled={sync.isPending} />
                <View className="mt-2">
                  <Button
                    variant="ghost"
                    label={auto ? "Automatic sync: on (tap to turn off)" : "Automatic sync: off (tap to turn on)"}
                    onPress={() => setAutoSync(!auto).then(() => setAuto(!auto))}
                  />
                </View>
              </View>
            )}
            <View className="mt-2">
              <Button variant="ghost" label="Open Health Connect settings" onPress={() => openHealthConnectSettings()} />
            </View>
          </View>
        )}
      </GlassCard>

      <GlassCard title="Last sync">
        <Text className="text-white">{lastSync ? new Date(lastSync).toLocaleString() : "Never synced"}</Text>
        <Text className="mt-1 text-xs text-white/50">{hcRows} of the last 30 days currently hold synced steps.</Text>
      </GlassCard>

      <GlassCard title="How it works">
        <Text className="text-sm text-white/60">
          • Only step counts are read, and only the last 30 days. Nothing else leaves Health Connect.{"\n"}
          • Synced days replace typed ones; days with no Health Connect data are left alone, so you can still type those.{"\n"}
          • Google Fit: its steps appear here only if Google Fit (or your fitness app or watch app) writes them into Health Connect. Google is retiring the Fit
          APIs, so this app does not talk to Google Fit directly.{"\n"}
          • Steps are never used for XP or challenges, so a wrong or missing number cannot change your levels.{"\n"}
          • Health Connect works only in a development build on an Android device, not in Expo Go.
        </Text>
      </GlassCard>
    </ScrollView>
  );
}
