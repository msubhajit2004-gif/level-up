import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import {
  JOURNAL_PROMPTS,
  MOOD_LABELS,
  createJournal,
  deleteJournal,
  deleteMood,
  fetchJournal,
  fetchMoodByDay,
  fetchMoodRecent,
  logMood,
  updateJournal,
  validateOptionalText,
  validateRequiredText,
} from "@levelup/shared";
import { Button, Field, GlassCard, PageTitle, Pills } from "../components/ui";
import { useAction, useDebounced, useToday } from "../lib/hooks";
import { supabase } from "../lib/supabase";

const MOOD_TONE = ["", "bg-red-400/70", "bg-orange-400/70", "bg-yellow-300/70", "bg-lime-400/70", "bg-emerald-400/70"];

export function MindScreen({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);

  const recent = useQuery({ queryKey: ["moodRecent", userId], queryFn: () => fetchMoodRecent(supabase, userId) });
  const byDay = useQuery({ queryKey: ["moodByDay", userId], queryFn: () => fetchMoodByDay(supabase, 14) });
  const [mood, setMood] = useState(0);
  const [energy, setEnergy] = useState(0);
  const [note, setNote] = useState("");
  const [moodErr, setMoodErr] = useState<string | undefined>();
  const saveMood = useAction((v: { mood: number; energy: number | null; note: string }) => logMood(supabase, userId, { day: today!, ...v }), () => { setMood(0); setEnergy(0); setNote(""); return "Check-in saved"; });
  const removeMood = useAction((id: string) => deleteMood(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  const [search, setSearch] = useState("");
  const term = useDebounced(search, 350);
  const [limit, setLimit] = useState(10);
  const journal = useQuery({ queryKey: ["journal", userId, limit, term], queryFn: () => fetchJournal(supabase, userId, { limit, search: term }) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prompt, setPrompt] = useState<string>(JOURNAL_PROMPTS[0]);
  const [jErr, setJErr] = useState<string | undefined>();
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const addEntry = useAction((v: { title: string; body: string }) => createJournal(supabase, userId, { day: today!, ...v }), () => { setTitle(""); setBody(""); return "Entry saved"; });
  const saveEdit = useAction((v: { id: string; title: string; body: string }) => updateJournal(supabase, v.id, v), () => { setEditId(null); return "Entry updated"; });
  const removeEntry = useAction((id: string) => deleteJournal(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  if (!today) return <Text className="p-6 text-white/50">Loading…</Text>;
  const todays = (recent.data ?? []).filter((m) => m.day === today);

  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Mind" subtitle="Mood check-ins and a private journal. Only you can read them." />

      <GlassCard title="How are you feeling?">
        <Pills label="Mood" value={mood || ""} options={[1, 2, 3, 4, 5].map((n) => ({ value: n as number, label: `${n} ${MOOD_LABELS[n]}` }))} onChange={setMood} />
        <Pills label="Energy (optional)" value={energy || ""} options={[1, 2, 3, 4, 5].map((n) => ({ value: n as number, label: String(n) }))} onChange={(n) => setEnergy(energy === n ? 0 : n)} />
        <Field label="Note (optional)" value={note} onChangeText={setNote} error={moodErr} />
        <Button label="Save check-in" disabled={saveMood.isPending} onPress={() => {
          const err = mood === 0 ? "Pick how you feel" : validateOptionalText("Note", note, 280);
          setMoodErr(err ?? undefined);
          if (!err) saveMood.mutate({ mood, energy: energy || null, note });
        }} />
        {todays.map((m) => (
          <View key={m.id} className="mt-2 flex-row justify-between">
            <Text className="flex-1 text-xs text-white/60">Mood {m.mood} ({MOOD_LABELS[m.mood]}){m.energy ? `, energy ${m.energy}` : ""}{m.note ? `: ${m.note}` : ""}</Text>
            <Pressable onPress={() => removeMood.mutate(m.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
          </View>
        ))}
      </GlassCard>

      <GlassCard title="Last 14 days">
        {(byDay.data ?? []).length === 0 ? <Text className="text-sm text-white/40">No check-ins yet.</Text> : (
          <View className="h-28 flex-row items-end gap-1">
            {(byDay.data ?? []).map((d) => (
              <View key={d.day} className="flex-1 items-center">
                <View className={`w-full rounded-t ${MOOD_TONE[Math.round(d.avg)]}`} style={{ height: `${(d.avg / 5) * 100}%` }} />
                <Text className="text-[10px] text-white/40">{d.day.slice(8)}</Text>
              </View>
            ))}
          </View>
        )}
        <Text className="mt-2 text-xs text-white/30">Bars show the daily average (1 to 5). This is a personal log, not a clinical tool. If you are struggling, consider talking to someone you trust or a professional.</Text>
      </GlassCard>

      <GlassCard title="Journal">
        <Field label="Title (optional)" value={title} onChangeText={setTitle} />
        <Text className="mb-1 text-xs text-white/60">Entry</Text>
        <TextInput value={body} onChangeText={setBody} multiline placeholder={prompt} placeholderTextColor="rgba(255,255,255,0.3)" textAlignVertical="top" className="mb-2 min-h-32 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-white" />
        <Text className="mb-2 text-xs text-white/30">{body.length.toLocaleString()} / 10,000</Text>
        {jErr && <Text className="mb-2 text-xs text-red-300">{jErr}</Text>}
        <Button label="Save entry" disabled={addEntry.isPending} onPress={() => {
          const err = validateRequiredText("Entry", body, 10000) ?? validateOptionalText("Title", title, 100);
          setJErr(err ?? undefined);
          if (!err) addEntry.mutate({ title, body });
        }} />
        <View className="mt-2"><Button variant="ghost" label="New prompt" onPress={() => setPrompt(JOURNAL_PROMPTS[(JOURNAL_PROMPTS.indexOf(prompt as (typeof JOURNAL_PROMPTS)[number]) + 1) % JOURNAL_PROMPTS.length])} /></View>
        <Text className="mt-2 text-xs text-white/30">Private to your account and protected by row-level security. It is stored by Supabase but is not end-to-end encrypted.</Text>

        <View className="mt-4"><Field label="Search your entries" value={search} onChangeText={(t) => { setSearch(t); setLimit(10); }} /></View>
        {(journal.data?.rows ?? []).map((j) => (
          <View key={j.id} className="mb-2 rounded-xl border border-white/10 bg-black/20 p-3">
            {editId === j.id ? (
              <View>
                <Field label="Title" value={editTitle} onChangeText={setEditTitle} />
                <TextInput value={editBody} onChangeText={setEditBody} multiline textAlignVertical="top" className="mb-2 min-h-28 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-white" />
                <Button label="Save" onPress={() => { if (!validateRequiredText("Entry", editBody, 10000) && !validateOptionalText("Title", editTitle, 100)) saveEdit.mutate({ id: j.id, title: editTitle, body: editBody }); }} />
                <Pressable onPress={() => setEditId(null)} className="mt-2"><Text className="text-center text-xs text-white/40">Cancel</Text></Pressable>
              </View>
            ) : (
              <View>
                <View className="flex-row justify-between">
                  <Text className="flex-1 text-xs text-white/40">{j.day}{j.title ? ` · ${j.title}` : ""}</Text>
                  <Pressable onPress={() => { setEditId(j.id); setEditBody(j.body); setEditTitle(j.title ?? ""); }} hitSlop={8}><Text className="mr-3 text-xs text-white/60">Edit</Text></Pressable>
                  <Pressable onPress={() => removeEntry.mutate(j.id)} hitSlop={8}><Text className="text-xs text-white/40">Delete</Text></Pressable>
                </View>
                <Text className="mt-1 text-sm text-white">{j.body}</Text>
              </View>
            )}
          </View>
        ))}
        {journal.data?.total === 0 && <Text className="text-sm text-white/40">{term ? "No entries match your search." : "No entries yet."}</Text>}
        {journal.data && journal.data.rows.length < journal.data.total && <Button variant="ghost" label={`Load more (${journal.data.rows.length} of ${journal.data.total})`} onPress={() => setLimit((l) => l + 10)} />}
      </GlassCard>
    </ScrollView>
  );
}
