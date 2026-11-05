import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  CARE_CATEGORIES,
  CARE_INTERVALS,
  CARE_LABELS,
  careStatus,
  createCareItem,
  deleteCareItem,
  fetchCareDoneOn,
  fetchCareItems,
  fetchCareLastDone,
  setCareDone,
  validateOptionalText,
  validateRequiredText,
  type CareItem,
} from "@levelup/shared";
import { Button, CheckRow, Field, GlassCard, PageTitle, Pills } from "../components/ui";
import { useAction, useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";

const TIME_LABEL = { am: "Morning", pm: "Evening", any: "Any time" } as const;

export function SelfCareScreen({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);
  const items = useQuery({ queryKey: ["careItems", userId], queryFn: () => fetchCareItems(supabase, userId) });
  const last = useQuery({ queryKey: ["careLast", userId], queryFn: () => fetchCareLastDone(supabase) });
  const doneToday = useQuery({ queryKey: ["careToday", userId, today], queryFn: () => fetchCareDoneOn(supabase, userId, today!), enabled: !!today });

  const [category, setCategory] = useState<CareItem["category"]>("skincare");
  const [title, setTitle] = useState("");
  const [every, setEvery] = useState(1);
  const [tod, setTod] = useState<CareItem["time_of_day"]>("any");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | undefined>();
  const add = useAction((v: Parameters<typeof createCareItem>[2]) => createCareItem(supabase, userId, v), () => { setTitle(""); setNotes(""); return "Added"; });
  const toggle = useAction((v: { id: string; done: boolean }) => setCareDone(supabase, userId, v.id, today!, v.done), () => undefined);
  const remove = useAction((id: string) => deleteCareItem(supabase, id), () => ({ kind: "info" as const, message: "Removed (its history was removed too)" }));

  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;
  const all = items.data ?? [];

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Self-care" subtitle="Skincare, haircare and grooming schedules. Tick items off as you do them; nothing here earns XP." />

      <GlassCard title="Add an item">
        <Pills label="Type" value={category} options={CARE_CATEGORIES.map((c) => ({ value: c, label: CARE_LABELS[c] }))} onChange={setCategory} />
        <Field label="What" value={title} onChangeText={setTitle} placeholder="e.g. Moisturiser" error={err} />
        <Pills label="How often" value={every} options={CARE_INTERVALS.map((i) => ({ value: i.days as number, label: i.label }))} onChange={setEvery} />
        <Pills label="Time of day" value={tod} options={(["any", "am", "pm"] as const).map((t) => ({ value: t, label: TIME_LABEL[t] }))} onChange={setTod} />
        <Field label="Notes (optional)" value={notes} onChangeText={setNotes} />
        <Button label="Add" disabled={add.isPending} onPress={() => {
          const e = validateRequiredText("Name", title, 80) ?? validateOptionalText("Notes", notes, 200);
          setErr(e ?? undefined);
          if (!e) add.mutate({ category, title, every_days: every, time_of_day: tod, notes: notes || null });
        }} />
        <Text className="mt-2 text-xs text-white/30">Up to 40 items.</Text>
      </GlassCard>

      {all.length === 0 && !items.isLoading && <GlassCard title="Your routine"><Text className="text-sm text-white/40">Nothing yet. Add an item to start.</Text></GlassCard>}
      {CARE_CATEGORIES.map((c) => {
        const list = all.filter((i) => i.category === c);
        if (list.length === 0) return null;
        return (
          <GlassCard key={c} title={CARE_LABELS[c]}>
            {list.map((i) => {
              const done = doneToday.data?.has(i.id) ?? false;
              const st = careStatus(i, last.data?.get(i.id) ?? null, today);
              const chip = st.state === "done_today" ? "Done today" : st.state === "never" ? "Not done yet" : st.state === "due" ? "Due" : `In ${st.dueInDays} day${st.dueInDays === 1 ? "" : "s"}`;
              const every = CARE_INTERVALS.find((x) => x.days === i.every_days)?.label ?? `Every ${i.every_days} days`;
              return <CheckRow key={i.id} checked={done} label={i.title} hint={`${chip} · ${every} · ${TIME_LABEL[i.time_of_day]}${i.notes ? ` · ${i.notes}` : ""}`} onToggle={() => toggle.mutate({ id: i.id, done: !done })} onRemove={() => remove.mutate(i.id)} />;
            })}
          </GlassCard>
        );
      })}
    </ScrollView>
  );
}
