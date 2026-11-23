"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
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
import { Card, PageTitle } from "@/components/ui";
import { useAction, useSupabase, useToday } from "@/lib/hooks";
import ParticleButton from "@/components/ParticleButton";

const TIME_LABEL = { am: "Morning", pm: "Evening", any: "Any time" } as const;

export function SelfCareView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const { data: today } = useToday(userId);
  const items = useQuery({ queryKey: ["careItems", userId], queryFn: () => fetchCareItems(supabase, userId) });
  const last = useQuery({ queryKey: ["careLast", userId], queryFn: () => fetchCareLastDone(supabase) });
  const doneToday = useQuery({ queryKey: ["careToday", userId, today], queryFn: () => fetchCareDoneOn(supabase, userId, today!), enabled: !!today });

  const [category, setCategory] = useState<CareItem["category"]>("skincare");
  const [title, setTitle] = useState("");
  const [every, setEvery] = useState(1);
  const [tod, setTod] = useState<CareItem["time_of_day"]>("any");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const add = useAction((v: Parameters<typeof createCareItem>[2]) => createCareItem(supabase, userId, v), () => {
    setTitle("");
    setNotes("");
    return "Added";
  });
  const toggle = useAction((v: { id: string; done: boolean }) => setCareDone(supabase, userId, v.id, today!, v.done), () => undefined);
  const remove = useAction((id: string) => deleteCareItem(supabase, id), () => ({ kind: "info" as const, message: "Removed (its history was removed too)" }));

  if (!today) return <p className="text-ink-2">Loading…</p>;

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = validateRequiredText("Name", title, 80);
    const n = validateOptionalText("Notes", notes, 200);
    setErr(t ?? n);
    if (!t && !n) add.mutate({ category, title, every_days: every, time_of_day: tod, notes: notes || null });
  }

  const all = items.data ?? [];
  return (
    <>
      <PageTitle title="Self-care" subtitle="Skincare, haircare and grooming routines." />
      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Add an item">
          <form onSubmit={submit} noValidate className="space-y-2">
            <label className="block text-xs text-ink-2">
              Type
              <select className="input mt-1" value={category} onChange={(e) => setCategory(e.target.value as CareItem["category"])}>
                {CARE_CATEGORIES.map((c) => <option key={c} value={c}>{CARE_LABELS[c]}</option>)}
              </select>
            </label>
            <label className="block text-xs text-ink-2">
              What
              <input className="input mt-1" placeholder="e.g. Moisturiser" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="block text-xs text-ink-2">
              How often
              <select className="input mt-1" value={every} onChange={(e) => setEvery(Number(e.target.value))}>
                {CARE_INTERVALS.map((i) => <option key={i.days} value={i.days}>{i.label}</option>)}
              </select>
            </label>
            <label className="block text-xs text-ink-2">
              Time of day
              <select className="input mt-1" value={tod} onChange={(e) => setTod(e.target.value as CareItem["time_of_day"])}>
                {(["any", "am", "pm"] as const).map((t) => <option key={t} value={t}>{TIME_LABEL[t]}</option>)}
              </select>
            </label>
            <label className="block text-xs text-ink-2">
              Notes (optional)
              <input className="input mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            {err && <p className="text-xs text-red-300">{err}</p>}
            <button className="btn w-full" disabled={add.isPending}>Add</button>
            <p className="text-xs text-ink-3">Up to 40 items.</p>
          </form>
        </Card>

        <div className="space-y-4 md:col-span-2">
          {all.length === 0 && !items.isLoading && (
            <Card title="Your routine"><p className="text-sm text-ink-3">Nothing yet. Add an item to start.</p></Card>
          )}
          {CARE_CATEGORIES.map((c) => {
            const list = all.filter((i) => i.category === c);
            if (list.length === 0) return null;
            return (
              <Card key={c} title={CARE_LABELS[c]}>
                <ul className="space-y-2">
                  {list.map((i) => {
                    const done = doneToday.data?.has(i.id) ?? false;
                    const st = careStatus(i, last.data?.get(i.id) ?? null, today);
                    const chip = st.state === "done_today" ? { t: "Done today", c: "text-emerald-300" } : st.state === "never" ? { t: "Not done yet", c: "text-ink-2" } : st.state === "due" ? { t: "Due", c: "text-amber-300" } : { t: `In ${st.dueInDays} day${st.dueInDays === 1 ? "" : "s"}`, c: "text-ink-3" };
                    return (
                      <li key={i.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
                        <ParticleButton
                          variant="icon"
                          role="checkbox"
                          aria-checked={done}
                          aria-label={`${i.title}: ${done ? "undo" : "done today"}`}
                          particles={!done}
                          pendingLabel={null}
                          successLabel={null}
                          errorLabel={null}
                          announce={{ pending: "Saving", success: done ? "Undone" : "Marked done today", error: "Could not save, try again" }}
                          className="-mx-1.5 flex h-9 w-9 shrink-0 items-center justify-center"
                          onClick={() => toggle.mutateAsync({ id: i.id, done: !done })}
                        >
                          <span className={`flex h-5 w-5 items-center justify-center rounded border text-xs ${done ? "border-neon-400 bg-neon-400 text-on-neon" : "border-white/40"}`}>
                            {done && <span aria-hidden>✓</span>}
                          </span>
                        </ParticleButton>
                        <span className="min-w-0 flex-1">
                          <span className={done ? "text-ink-3 line-through" : ""}>{i.title}</span>
                          <span className="block text-xs text-ink-3">{CARE_INTERVALS.find((x) => x.days === i.every_days)?.label ?? `Every ${i.every_days} days`} · {TIME_LABEL[i.time_of_day]}{i.notes ? ` · ${i.notes}` : ""}</span>
                        </span>
                        <span className={`text-xs ${chip.c}`}>{chip.t}</span>
                        <button className="inline-flex min-h-9 items-center px-1 text-xs text-ink-3 hover:text-red-300" onClick={() => remove.mutate(i.id)}>Remove</button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
      </div>
    </>
  );
}
