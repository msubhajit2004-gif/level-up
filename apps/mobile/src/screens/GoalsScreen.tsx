import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { createGoal, deleteGoal, validateGoalTitle, validateTargetDate } from "@levelup/shared";
import { Button, Field, GlassCard, PageTitle } from "../components/ui";
import { useGoalComplete, useGoals, useRefreshAll, useXpRules } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

export function GoalsScreen({ userId }: { userId: string }) {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data: goals, isLoading, error } = useGoals(userId);
  const rules = useXpRules();
  const complete = useGoalComplete();
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [errors, setErrors] = useState<{ title?: string; target?: string }>({});

  const add = useMutation({
    mutationFn: () => createGoal(supabase, userId, title, target.trim() || null),
    onSuccess: () => {
      setTitle("");
      setTarget("");
      refresh();
      toast("success", "Goal added");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteGoal(supabase, id),
    onSuccess: () => {
      refresh();
      toast("info", "Goal deleted");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  function submit() {
    const next = { title: validateGoalTitle(title) ?? undefined, target: validateTargetDate(target) ?? undefined };
    setErrors(next);
    if (!next.title && !next.target) add.mutate();
  }

  const active = (goals ?? []).filter((g) => !g.completed_at);
  const done = (goals ?? []).filter((g) => g.completed_at);
  const rule = rules.data?.find((r) => r.source === "goal");

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle
        title="Goals"
        subtitle={rule ? `+${rule.amount} XP per goal completed, up to ${rule.daily_cap} XP per 24 hours. Completed goals keep their XP.` : undefined}
      />
      <GlassCard title="New goal">
        <Field label="Goal title" value={title} onChangeText={setTitle} placeholder="e.g. Finish the DSA sheet" error={errors.title} />
        <Field label="Target date (optional)" value={target} onChangeText={setTarget} placeholder="YYYY-MM-DD" autoCapitalize="none" error={errors.target} />
        <Button label="Add goal" onPress={submit} disabled={add.isPending} />
        <Text className="mt-2 text-xs text-white/30">Up to 50 active goals.</Text>
      </GlassCard>

      <GlassCard title={`Active (${active.length})`}>
        {isLoading && <Text className="text-sm text-white/50">Loading…</Text>}
        {error && <Text className="text-sm text-red-300">Could not load goals: {(error as Error).message}</Text>}
        {goals && active.length === 0 && <Text className="text-sm text-white/40">No active goals.</Text>}
        {active.map((g) => (
          <View key={g.id} className="mb-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
            <Text className="text-white" numberOfLines={2}>{g.title}</Text>
            {g.target_date && <Text className="text-xs text-white/40">Target {g.target_date}</Text>}
            <View className="mt-2 flex-row items-center justify-between">
              <View className="flex-1 pr-4">
                <Button variant="ghost" label="Complete" disabled={complete.isPending} onPress={() => complete.mutate(g.id)} />
              </View>
              <Pressable onPress={() => remove.mutate(g.id)} disabled={remove.isPending} hitSlop={8}>
                <Text className="text-xs text-white/40">Delete</Text>
              </Pressable>
            </View>
          </View>
        ))}
      </GlassCard>

      {done.length > 0 && (
        <GlassCard title={`Completed (${done.length})`}>
          {done.map((g) => (
            <View key={g.id} className="mb-2 flex-row items-center">
              <Text className="mr-2 text-white/50">✓</Text>
              <Text className="flex-1 text-white/50 line-through" numberOfLines={1}>{g.title}</Text>
              <Pressable onPress={() => remove.mutate(g.id)} disabled={remove.isPending} hitSlop={8}>
                <Text className="text-xs text-white/40">Delete</Text>
              </Pressable>
            </View>
          ))}
        </GlassCard>
      )}
    </ScrollView>
  );
}
