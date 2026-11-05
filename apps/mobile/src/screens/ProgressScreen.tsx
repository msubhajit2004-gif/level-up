import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  activityStreak,
  claimChallenge,
  fetchAchievements,
  fetchChallenges,
  fetchDailyActivity,
  heatLevel,
  heatmapWeeks,
  percentChange,
  unlockAndDescribeAchievements,
  weekOverWeek,
  type DayActivity,
} from "@levelup/shared";
import { Button, GlassCard, PageTitle, Pills, ProgressBar } from "../components/ui";
import { useAction, useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

const HEAT = ["bg-white/5", "bg-brand-700/30", "bg-brand-600/50", "bg-brand-500/75", "bg-brand-300"];

function Bars({ title, unit, values, color }: { title: string; unit: string; values: number[]; color: string }) {
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <View className="mb-4" accessible accessibilityLabel={`${title}: ${total.toLocaleString()} ${unit} in total over ${values.length} days`}>
      <Text className="mb-1 text-xs font-semibold uppercase tracking-widest text-white/50">{title}</Text>
      <View className="h-16 flex-row items-end gap-px">
        {values.map((v, i) => <View key={i} className={`flex-1 rounded-t ${v > 0 ? color : "bg-white/5"}`} style={{ height: `${Math.max(v > 0 ? 6 : 3, (v / max) * 100)}%` }} />)}
      </View>
      <Text className="mt-1 text-[11px] text-white/40">{total > 0 ? `${total.toLocaleString()} ${unit} in total` : "Nothing logged in this range"}</Text>
    </View>
  );
}

export function ProgressScreen({ userId }: { userId: string }) {
  const toast = useToastStore((s) => s.push);
  const { data: today } = useToday(userId);
  const activity = useQuery({ queryKey: ["activity", userId, today], queryFn: () => fetchDailyActivity(supabase, 90), enabled: !!today });
  const challenges = useQuery({ queryKey: ["challenges", userId], queryFn: () => fetchChallenges(supabase) });
  const badges = useQuery({ queryKey: ["achievements", userId], queryFn: () => fetchAchievements(supabase) });
  const [range, setRange] = useState<14 | 30 | 90>(30);

  useEffect(() => {
    let cancelled = false;
    unlockAndDescribeAchievements(supabase)
      .then((titles) => {
        if (cancelled || titles.length === 0) return;
        for (const t of titles) toast("success", `Achievement unlocked: ${t}`);
        void badges.refetch();
      })
      .catch(() => undefined); // best effort: the list below shows any real error
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const claim = useAction((key: string) => claimChallenge(supabase, key), (r) =>
    r.xp_awarded > 0 ? `Challenge claimed. +${r.xp_awarded} XP` : { kind: "info" as const, message: r.already_claimed ? "Already claimed this week" : "Claimed. No XP (daily challenge cap reached)" });

  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;
  const days: DayActivity[] = activity.data ?? [];
  const streak = activityStreak(days, today);
  const w = weekOverWeek(days);
  const slice = days.slice(-range);
  const unlocked = (badges.data ?? []).filter((b) => b.unlocked_at).length;
  const pct = (cur: number, prev: number) => {
    const p = w.hasPrevious ? percentChange(cur, prev) : null;
    return p == null ? (w.hasPrevious ? "no baseline" : "needs 2 weeks") : `${p >= 0 ? "+" : ""}${p}% vs last week`;
  };

  return (
    <ScrollView contentContainerClassName="p-5 pb-24">
      <PageTitle title="Progress" subtitle="Your activity, weekly challenges and achievements. Badges award no XP; challenges award a little, once a week." />

      <GlassCard title="Activity streak">
        {activity.isLoading ? <Text className="text-sm text-white/40">Loading…</Text> : activity.error ? <Text className="text-sm text-red-300">Could not load activity.</Text> : (
          <View>
            <Text className="text-5xl font-bold text-brand-300">{streak}</Text>
            <Text className="text-xs text-white/40">{streak === 1 ? "day" : "days"} in a row with something logged</Text>
          </View>
        )}
      </GlassCard>

      <GlassCard title="This week">
        <View className="flex-row flex-wrap gap-4">
          {([["XP", w.current.xp, w.previous.xp], ["Habits", w.current.habits_done, w.previous.habits_done], ["Workouts", w.current.workouts, w.previous.workouts], ["Focus min", w.current.focus_minutes, w.previous.focus_minutes]] as const).map(([label, cur, prev]) => (
            <View key={label} className="w-[45%]">
              <Text className="text-2xl font-bold text-white">{cur.toLocaleString()}</Text>
              <Text className="text-xs text-white/50">{label}</Text>
              <Text className="text-[11px] text-white/40">{pct(cur, prev)}</Text>
            </View>
          ))}
        </View>
        <Text className="mt-3 text-xs text-white/40">{w.current.active_days} of the last 7 days had something logged.</Text>
      </GlassCard>

      <GlassCard title="Weekly challenges">
        <Text className="mb-3 text-xs text-white/40">Progress counts only activity that already earned XP. Each challenge pays 30 XP once a week (at most 90 XP a week). Weeks run Monday to Sunday in your timezone.</Text>
        {challenges.error && <Text className="text-sm text-red-300">Could not load challenges.</Text>}
        {(challenges.data ?? []).map((c) => {
          const done = c.progress >= c.target;
          return (
            <View key={c.key} className="mb-3 rounded-xl border border-white/10 bg-black/20 p-4">
              <Text className="text-sm font-semibold text-white">{c.title}</Text>
              <Text className="mb-2 text-xs text-white/50">{c.description}</Text>
              <ProgressBar value={Math.min(1, c.progress / c.target)} />
              <Text className="mb-3 mt-1 text-xs text-white/40">{Math.min(c.progress, c.target)} / {c.target}</Text>
              <Button label={c.claimed ? "Claimed" : done ? `Claim ${c.xp} XP` : "In progress"} onPress={() => claim.mutate(c.key)} disabled={!done || c.claimed || claim.isPending} />
            </View>
          );
        })}
      </GlassCard>

      <GlassCard title="Last 12 weeks">
        <ScrollView horizontal>
          <View className="flex-row gap-1" accessible accessibilityLabel="Activity heatmap for the last 12 weeks">
            {heatmapWeeks(days.slice(-84)).map((col, i) => (
              <View key={i} className="gap-1">
                {col.map((d, j) => <View key={j} className={`h-4 w-4 rounded-sm ${d ? HEAT[heatLevel(d)] : "bg-transparent"}`} />)}
              </View>
            ))}
          </View>
        </ScrollView>
        <Text className="mt-2 text-[11px] text-white/40">Darker means more areas were logged that day.</Text>
      </GlassCard>

      <GlassCard title="Trends">
        <Pills value={range} options={[14, 30, 90].map((r) => ({ value: r as 14 | 30 | 90, label: `${r} days` }))} onChange={setRange} />
        <Bars title="XP earned" unit="XP" values={slice.map((d) => d.xp)} color="bg-brand-500/70" />
        <Bars title="Focus minutes" unit="min" values={slice.map((d) => d.focus_minutes)} color="bg-brand-400/70" />
        <Bars title="Water" unit="ml" values={slice.map((d) => d.water_ml)} color="bg-sky-400/60" />
        <Bars title="Sleep" unit="min" values={slice.map((d) => d.sleep_min)} color="bg-indigo-400/60" />
        <Bars title="Steps" unit="steps" values={slice.map((d) => d.steps ?? 0)} color="bg-emerald-400/60" />
      </GlassCard>

      <GlassCard title={`Achievements (${unlocked} of ${(badges.data ?? []).length})`}>
        {badges.error && <Text className="text-sm text-red-300">Could not load achievements.</Text>}
        {(badges.data ?? []).map((b) => (
          <View key={b.key} className={`mb-2 rounded-xl border p-3 ${b.unlocked_at ? "border-brand-400/50 bg-brand-600/10" : "border-white/10 bg-black/20"}`}>
            <View className="flex-row justify-between">
              <Text className={b.unlocked_at ? "font-semibold text-white" : "font-semibold text-white/60"}>{b.title}</Text>
              <Text accessibilityLabel={b.unlocked_at ? "Unlocked" : "Locked"}>{b.unlocked_at ? "★" : "🔒"}</Text>
            </View>
            <Text className="text-xs text-white/50">{b.description}</Text>
            {b.unlocked_at ? <Text className="mt-1 text-[11px] text-brand-300">Unlocked {new Date(b.unlocked_at).toLocaleDateString()}</Text> : (
              <View className="mt-2"><ProgressBar value={Math.min(1, b.value / b.threshold)} /><Text className="mt-1 text-[11px] text-white/40">{Math.min(b.value, b.threshold).toLocaleString()} / {b.threshold.toLocaleString()}</Text></View>
            )}
          </View>
        ))}
      </GlassCard>
    </ScrollView>
  );
}
