import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { archiveHabit, createHabit, validateHabitTitle } from "@levelup/shared";
import { HabitList } from "../components/HabitList";
import { Button, Field, GlassCard, PageTitle } from "../components/ui";
import { useDashboard, useRefreshAll, useXpRules } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

export function HabitsScreen({ userId }: { userId: string }) {
  const refresh = useRefreshAll();
  const toast = useToastStore((s) => s.push);
  const { data, isLoading, error } = useDashboard(userId);
  const rules = useXpRules();
  const [title, setTitle] = useState("");
  const [formError, setFormError] = useState<string | undefined>();

  const add = useMutation({
    mutationFn: (t: string) => createHabit(supabase, userId, t),
    onSuccess: () => {
      setTitle("");
      refresh();
      toast("success", "Habit added");
    },
    onError: (e: Error) => toast("error", e.message),
  });
  const archive = useMutation({
    mutationFn: (id: string) => archiveHabit(supabase, id),
    onSuccess: () => {
      refresh();
      toast("info", "Habit archived");
    },
    onError: (e: Error) => toast("error", e.message),
  });

  function submit() {
    const err = validateHabitTitle(title) ?? undefined;
    setFormError(err);
    if (!err) add.mutate(title);
  }

  const rule = rules.data?.find((r) => r.source === "habit");

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle
        title="Habits"
        subtitle={rule ? `+${rule.amount} XP per habit completed, up to ${rule.daily_cap} XP per 24 hours. Each habit counts once per day.` : undefined}
      />
      <GlassCard title="New habit">
        <Field label="Habit name" value={title} onChangeText={setTitle} placeholder="e.g. Read 20 minutes" error={formError} />
        <Button label="Add habit" onPress={submit} disabled={add.isPending} />
        <Text className="mt-2 text-xs text-white/30">Up to 20 active habits. Archive one to make room.</Text>
      </GlassCard>
      <GlassCard title="Your habits">
        {isLoading && <Text className="text-sm text-white/50">Loading…</Text>}
        {error && <Text className="text-sm text-red-300">Could not load habits: {(error as Error).message}</Text>}
        {data && data.habits.length === 0 && <Text className="text-sm text-white/40">No active habits yet. Add one above.</Text>}
        {data && data.habits.length > 0 && (
          <View>
            <HabitList habits={data.habits} onArchive={(id) => archive.mutate(id)} />
          </View>
        )}
      </GlassCard>
    </ScrollView>
  );
}
