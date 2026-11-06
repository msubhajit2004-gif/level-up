"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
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
import { Card, PageTitle } from "@/components/ui";
import { useAction, useDebounced, useSupabase, useToday } from "@/lib/hooks";
import type { MouseEvent as ReactMouseEvent } from "react";
import ParticleButton from "@/components/ParticleButton";

const MOOD_TONE = ["", "bg-red-400/70", "bg-orange-400/70", "bg-yellow-300/70", "bg-lime-400/70", "bg-emerald-400/70"];

export function MindView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);

  // ---------------- mood
  const recent = useQuery({ queryKey: ["moodRecent", userId], queryFn: () => fetchMoodRecent(supabase, userId) });
  const byDay = useQuery({ queryKey: ["moodByDay", userId], queryFn: () => fetchMoodByDay(supabase, 14) });
  const [mood, setMood] = useState(0);
  const [energy, setEnergy] = useState(0);
  const [note, setNote] = useState("");
  const [moodErr, setMoodErr] = useState<string | null>(null);
  const saveMood = useAction((v: { mood: number; energy: number | null; note: string }) => logMood(supabase, userId, { day: today!, ...v }), () => {
    setMood(0);
    setEnergy(0);
    setNote("");
    return "Check-in saved";
  });
  const removeMood = useAction((id: string) => deleteMood(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  // ---------------- journal
  const [search, setSearch] = useState("");
  const term = useDebounced(search, 350);
  const [limit, setLimit] = useState(10);
  const journal = useQuery({ queryKey: ["journal", userId, limit, term], queryFn: () => fetchJournal(supabase, userId, { limit, search: term }) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prompt, setPrompt] = useState<string>(JOURNAL_PROMPTS[0]);
  const [jErr, setJErr] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const addEntry = useAction((v: { title: string; body: string }) => createJournal(supabase, userId, { day: today!, ...v }), () => {
    setTitle("");
    setBody("");
    return "Entry saved";
  });
  const saveEdit = useAction((v: { id: string; title: string; body: string }) => updateJournal(supabase, v.id, v), () => {
    setEditId(null);
    return "Entry updated";
  });
  const removeEntry = useAction((id: string) => deleteJournal(supabase, id), () => ({ kind: "info" as const, message: "Entry deleted" }));

  if (!today) return <p className="text-white/65">Loading…</p>;

  // Validation is unchanged; a failed validation cancels the click (the inline message is the feedback).
  function runMood(e: ReactMouseEvent<HTMLButtonElement>) {
    const n = validateOptionalText("Note", note, 280);
    const err = mood === 0 ? "Pick how you feel" : n;
    setMoodErr(err);
    if (err) {
      e.preventDefault();
      return;
    }
    return saveMood.mutateAsync({ mood, energy: energy || null, note });
  }
  function runEntry(e: ReactMouseEvent<HTMLButtonElement>) {
    const b = validateRequiredText("Entry", body, 10000);
    const t = validateOptionalText("Title", title, 100);
    setJErr(b ?? t);
    if (b || t) {
      e.preventDefault();
      return;
    }
    return addEntry.mutateAsync({ title, body });
  }

  const todays = (recent.data ?? []).filter((m) => m.day === today);

  return (
    <>
      <PageTitle title="Mind" subtitle="Mood check-ins and a private journal." />
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="How are you feeling?">
          <form onSubmit={(e) => e.preventDefault()} noValidate className="space-y-3">
            <div className="flex gap-2" role="radiogroup" aria-label="Mood">
              {[1, 2, 3, 4, 5].map((n) => (
                <button type="button" key={n} role="radio" aria-checked={mood === n} onClick={() => setMood(n)} className={`flex-1 rounded-xl border px-1 py-2 text-xs ${mood === n ? "border-neon-400/60 bg-neon-400/10 text-neon-200" : "border-white/15"}`}>
                  <span className="block text-lg font-semibold">{n}</span>
                  {MOOD_LABELS[n]}
                </button>
              ))}
            </div>
            <label className="block text-xs text-white/65">
              Energy (optional)
              <select className="input mt-1" value={energy} onChange={(e) => setEnergy(Number(e.target.value))}>
                <option value={0}>Not rated</option>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="block text-xs text-white/65">
              Note (optional)
              <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {moodErr && <p className="text-xs text-red-300">{moodErr}</p>}
            <ParticleButton type="submit" className="w-full" animateWidth={false} pendingLabel="Saving" successLabel="Check-in saved" onClick={runMood}>
              Save check-in
            </ParticleButton>
          </form>
          {todays.length > 0 && (
            <ul className="mt-3 space-y-1">
              {todays.map((m) => (
                <li key={m.id} className="flex items-center justify-between text-xs text-white/70">
                  <span>Mood {m.mood} ({MOOD_LABELS[m.mood]}){m.energy ? `, energy ${m.energy}` : ""}{m.note ? `: ${m.note}` : ""}</span>
                  <button className="btn-text" onClick={() => removeMood.mutate(m.id)}>Delete</button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Last 14 days">
          {(byDay.data ?? []).length === 0 ? (
            <p className="text-sm text-white/60">No check-ins yet.</p>
          ) : (
            <div className="flex h-32 items-end gap-1" aria-label="Average mood per day">
              {(byDay.data ?? []).map((d) => (
                <div key={d.day} className="flex h-full flex-1 flex-col items-center gap-1" title={`${d.day}: average ${d.avg} from ${d.n} check-in${d.n === 1 ? "" : "s"}`}>
                  {/* The bar's % height needs a definite-height parent, so it sits in a flex-1 area of the fixed-height column. */}
                  <div className="flex min-h-0 w-full flex-1 items-end">
                    <div className={`w-full rounded-t ${MOOD_TONE[Math.round(d.avg)]}`} style={{ height: `${(d.avg / 5) * 100}%` }} />
                  </div>
                  <span className="text-[11px] text-white/60">{d.day.slice(8)}</span>
                </div>
              ))}
            </div>
          )}
          {byDay.error && <p className="text-sm text-red-300">Could not load your mood history.</p>}
          <p className="mt-2 text-xs text-white/55">Bars show the daily average (1 to 5). This is a personal log, not a clinical tool. If you are struggling, consider talking to someone you trust or a professional.</p>
        </Card>

        <Card title="Journal" className="md:col-span-2">
          <form onSubmit={(e) => e.preventDefault()} noValidate className="space-y-2">
            <input className="input" placeholder="Title (optional)" aria-label="Entry title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <textarea className="input min-h-32" placeholder={prompt} aria-label="Journal entry" value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ghost" onClick={() => setPrompt(JOURNAL_PROMPTS[(JOURNAL_PROMPTS.indexOf(prompt as (typeof JOURNAL_PROMPTS)[number]) + 1) % JOURNAL_PROMPTS.length])}>New prompt</button>
              <ParticleButton type="submit" pendingLabel="Saving" successLabel="Entry saved" onClick={runEntry}>
                Save entry
              </ParticleButton>
              <span className="text-xs text-white/55">{body.length.toLocaleString()} / 10,000</span>
            </div>
            {jErr && <p className="text-xs text-red-300">{jErr}</p>}
            <p className="text-xs text-white/55">Private to your account and protected by row-level security. It is stored by Supabase but is not end-to-end encrypted.</p>
          </form>

          <input className="input mt-4" placeholder="Search your entries" aria-label="Search journal" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(10); }} />
          <ul className="mt-3 space-y-2">
            {(journal.data?.rows ?? []).map((j) => (
              <li key={j.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                {editId === j.id ? (
                  <form
                    noValidate
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!validateRequiredText("Entry", editBody, 10000) && !validateOptionalText("Title", editTitle, 100)) saveEdit.mutate({ id: j.id, title: editTitle, body: editBody });
                    }}
                  >
                    <input className="input" aria-label="Edit title" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                    <textarea className="input min-h-28" aria-label="Edit entry" value={editBody} onChange={(e) => setEditBody(e.target.value)} />
                    <div className="flex gap-2">
                      <button className="btn">Save</button>
                      <button type="button" className="btn-ghost" onClick={() => setEditId(null)}>Cancel</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <p className="flex items-center justify-between text-xs text-white/60">
                      <span>{j.day}{j.title ? ` · ${j.title}` : ""}</span>
                      <span>
                        <button className="btn-text" onClick={() => { setEditId(j.id); setEditBody(j.body); setEditTitle(j.title ?? ""); }}>Edit</button>
                        <button className="btn-text" onClick={() => removeEntry.mutate(j.id)}>Delete</button>
                      </span>
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{j.body}</p>
                  </>
                )}
              </li>
            ))}
            {journal.data?.total === 0 && <li className="text-sm text-white/60">{term ? "No entries match your search." : "No entries yet."}</li>}
          </ul>
          {journal.data && journal.data.rows.length < journal.data.total && (
            <button className="btn-ghost mt-3" onClick={() => setLimit((l) => l + 10)}>Load more ({journal.data.rows.length} of {journal.data.total})</button>
          )}
        </Card>
      </div>
    </>
  );
}
