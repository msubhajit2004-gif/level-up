import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { calorieProgress, getLifeLevel, logTodaySteps, stepProgress, updateStepGoal } from "@levelup/shared";
import { HabitList } from "../components/HabitList";
import { TodayStrip } from "../components/TodayStrip";
import { Button, GlassCard, ProgressBar } from "../components/ui";
import { useDashboard, useGoalComplete, useRefreshAll } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

function NumberForm({
  label,
  placeholder,
  min,
  max,
  busy,
  onSubmit,
}: {
  label: string;
  placeholder: string;
  min: number;
  max: number;
  busy: boolean;
  onSubmit: (n: number) => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit() {
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) {
      setError(`Enter a whole number between ${min.toLocaleString()} and ${max.toLocaleString()}`);
      return;
    }
    setError(null);
    onSubmit(n);
    setValue("");
  }
  return (
    <View className="mt-4">
      <TextInput
        value={value}
        onChangeText={setValue}
        keyboardType="number-pad"
        placeholder={placeholder}
        placeholderTextColor="rgba(255,255,255,0.3)"
        className="mb-2 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-white"
      />
      {error && <Text className="mb-2 text-xs text-red-300">{error}</Text>}
      <Button label={label} onPress={submit} disabled={busy} />
    </View>
  );
}

export function DashboardScreen({ userId, onGo }: { userId: string; onGo: (dest: "Habits" | "Goals" | "Fitness" | "Nutrition" | "Body") => void }) {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data, isLoading, error } = useDashboard(userId);
  const completeGoal = useGoalComplete();

  const stepsMut = useMutation({
    mutationFn: ({ n, day }: { n: number; day: string }) => logTodaySteps(supabase, n, day),
    onSuccess: () => {
      refresh();
      toast("success", "Today's steps saved");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const goalMut = useMutation({
    mutationFn: (n: number) => updateStepGoal(supabase, userId, n),
    onSuccess: () => {
      refresh();
      toast("success", "Step goal updated");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  if (isLoading) return <Text className="p-6 text-white/50">Loading your dashboard…</Text>;
  if (error || !data) return <Text className="p-6 text-red-300">Could not load dashboard: {(error as Error | null)?.message}</Text>;

  const life = getLifeLevel(data.totalXp);
  const stepGoal = data.profile?.daily_step_goal ?? 8000;
  const prog = stepProgress(data.todaySteps, stepGoal);
  const maxWeek = Math.max(stepGoal, ...data.weekSteps.map((d) => d.steps));
  const doneCount = data.habits.filter((h) => h.doneToday).length;

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <View className="mb-6 flex-row items-center justify-between">
        <View>
          <Text className="text-3xl font-bold text-white">
            LEVEL <Text className="text-brand-400">UP</Text>
          </Text>
          <Text className="text-sm text-white/50">Welcome, {data.profile?.display_name ?? "Player"}</Text>
        </View>
        <Button variant="ghost" label="Sign out" onPress={() => supabase.auth.signOut()} />
      </View>

      <GlassCard title="LIFE LEVEL">
        <View className="flex-row items-end justify-between">
          <Text className="text-5xl font-bold text-brand-300">{life.level}</Text>
          <Text className="text-sm text-white/50">{life.totalXp.toLocaleString()} XP total</Text>
        </View>
        <View className="mt-4">
          <ProgressBar value={life.progress} />
          <Text className="mt-2 text-xs text-white/40">
            {life.xpIntoLevel.toLocaleString()} / {life.xpForNextLevel.toLocaleString()} XP to level {life.level + 1}
          </Text>
          {data.totalXp === 0 && <Text className="mt-2 text-xs text-white/40">No XP yet. Complete a habit or a goal to earn some.</Text>}
        </View>
      </GlassCard>

      <GlassCard title="BODY LEVEL">
        {data.bodyLevel ? (
          <View>
            <View className="flex-row items-end justify-between">
              <Text className="text-5xl font-bold text-sky-300">{data.bodyLevel.level}</Text>
              <Text className="text-sm text-white/50">
                {Number(data.bodyLevel.goal.start_weight_kg).toLocaleString(undefined, { maximumFractionDigits: 1 })} →{" "}
                {Number(data.bodyLevel.goal.target_weight_kg).toLocaleString(undefined, { maximumFractionDigits: 1 })} kg
              </Text>
            </View>
            <View className="mt-4">
              <ProgressBar value={data.bodyLevel.maxLevel > 1 ? data.bodyLevel.unlocked / (data.bodyLevel.maxLevel - 1) : 0} />
              <Text className="mt-2 text-xs text-white/40">
                {data.bodyLevel.nextMilestoneKg != null ? `Next level at ${data.bodyLevel.nextMilestoneKg} kg (verified weigh-in)` : "Every milestone unlocked"}
              </Text>
            </View>
          </View>
        ) : (
          <View>
            <Text className="mb-3 text-sm text-white/40">No body goal yet. BODY LEVEL unlocks from verified weight milestones and is separate from LIFE LEVEL.</Text>
            <Button label="Open Body Vision" onPress={() => onGo("Body")} />
          </View>
        )}
      </GlassCard>

      <GlassCard title="Today's habits">
        {data.habits.length === 0 ? (
          <View>
            <Text className="mb-3 text-sm text-white/40">No habits yet.</Text>
            <Button label="Add your first habit" onPress={() => onGo("Habits")} />
          </View>
        ) : (
          <View>
            <Text className="mb-3 text-xs text-white/40">
              {doneCount} of {data.habits.length} done today
            </Text>
            <HabitList habits={data.habits} />
          </View>
        )}
      </GlassCard>

      <GlassCard title="Goals">
        <View className="flex-row gap-8">
          <View>
            <Text className="text-3xl font-bold text-white">{data.activeGoals.length}</Text>
            <Text className="text-xs text-white/40">active</Text>
          </View>
          <View>
            <Text className="text-3xl font-bold text-white">{data.completedGoalsCount}</Text>
            <Text className="text-xs text-white/40">completed</Text>
          </View>
        </View>
        {data.activeGoals.length === 0 ? (
          <View className="mt-4">
            <Text className="mb-3 text-sm text-white/40">No active goals.</Text>
            <Button label="Set a goal" onPress={() => onGo("Goals")} />
          </View>
        ) : (
          <View className="mt-4">
            {data.activeGoals.slice(0, 5).map((g) => (
              <View key={g.id} className="mb-2 flex-row items-center justify-between">
                <Text className="mr-3 flex-1 text-sm text-white/80" numberOfLines={1}>
                  {g.title}
                </Text>
                <View>
                  <Button variant="ghost" label="Complete" disabled={completeGoal.isPending} onPress={() => completeGoal.mutate(g.id)} />
                </View>
              </View>
            ))}
          </View>
        )}
      </GlassCard>

      <GlassCard title="Today's nutrition">
        {data.todayNutrition.entries === 0 ? (
          <View>
            <Text className="mb-3 text-sm text-white/40">Nothing logged today.</Text>
            <Button label="Log a meal" onPress={() => onGo("Nutrition")} />
          </View>
        ) : (
          <View>
            <Text className="text-3xl font-bold text-white">
              {data.todayNutrition.kcal.toLocaleString(undefined, { maximumFractionDigits: 0 })} <Text className="text-base text-white/50">kcal</Text>
            </Text>
            {data.profile?.daily_calorie_goal ? (
              <View className="mt-2">
                <ProgressBar value={calorieProgress(data.todayNutrition.kcal, data.profile.daily_calorie_goal)} />
                <Text className="mt-1 text-xs text-white/40">of {data.profile.daily_calorie_goal.toLocaleString()} goal</Text>
              </View>
            ) : null}
            <Text className="mt-2 text-xs text-white/50">
              P {data.todayNutrition.protein_g} g · C {data.todayNutrition.carbs_g} g · F {data.todayNutrition.fat_g} g
            </Text>
          </View>
        )}
      </GlassCard>

      <GlassCard title="Weight">
        {data.latestWeight ? (
          <View>
            <Text className="text-3xl font-bold text-white">
              {Number(data.latestWeight.weight_kg).toLocaleString(undefined, { maximumFractionDigits: 2 })} <Text className="text-base text-white/50">kg</Text>
            </Text>
            <Text className="text-xs text-white/40">Logged {data.latestWeight.day}</Text>
          </View>
        ) : (
          <View>
            <Text className="mb-3 text-sm text-white/40">No weight logged.</Text>
            <Button label="Log your weight" onPress={() => onGo("Fitness")} />
          </View>
        )}
      </GlassCard>

      <TodayStrip userId={userId} />

      <GlassCard title="Today's steps">
        <Text className="text-4xl font-bold text-white">{data.todaySteps?.toLocaleString() ?? "—"}</Text>
        <Text className="mb-3 text-xs text-white/40">
          {data.todaySteps == null ? "Nothing logged today" : `${Math.round(prog * 100)}% of`} {stepGoal.toLocaleString()} goal
        </Text>
        <ProgressBar value={prog} />
        {data.todayStepsSource === "health_connect" ? (
          <Text className="mt-3 text-xs text-emerald-300">Synced from Health Connect.</Text>
        ) : (
          <NumberForm label="Log steps" placeholder="Steps today" min={0} max={200000} busy={stepsMut.isPending} onSubmit={(n) => stepsMut.mutate({ n, day: data.today })} />
        )}
        <NumberForm label="Set goal" placeholder="Daily step goal" min={1000} max={100000} busy={goalMut.isPending} onSubmit={(n) => goalMut.mutate(n)} />
        <Text className="mt-3 text-xs text-white/30">Type steps here, or connect Health Connect (Health tab) to sync them. Measured data replaces typed data.</Text>
      </GlassCard>

      <GlassCard title="Last 7 days">
        <View className="h-28 flex-row items-end gap-2">
          {data.weekSteps.map((d) => (
            <View key={d.day} className="flex-1 items-center">
              <View className="w-full flex-1 justify-end">
                <View
                  className="w-full rounded-t bg-brand-500/70"
                  style={{ height: `${maxWeek ? (d.steps / maxWeek) * 100 : 0}%`, minHeight: d.steps ? 4 : 0 }}
                />
              </View>
              <Text className="mt-1 text-[10px] text-white/40">{d.day.slice(8)}</Text>
            </View>
          ))}
        </View>
      </GlassCard>
    </ScrollView>
  );
}
