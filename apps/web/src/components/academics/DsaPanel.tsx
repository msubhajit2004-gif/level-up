"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  createDsa,
  deleteDsa,
  fetchDsaProblems,
  fetchDsaSummary,
  isValidISODate,
  setDsaStatus,
  summarizeDsa,
  validateHttpUrl,
  validateOptionalInt,
  validateOptionalText,
  validateRequiredText,
  type DsaDifficulty,
  type DsaPlatform,
  type DsaStatus,
} from "@levelup/shared";
import { Card } from "@/components/ui";
import { useAction, useSupabase } from "@/lib/hooks";

const PLATFORMS: DsaPlatform[] = ["leetcode", "codeforces", "hackerrank", "geeksforgeeks", "codechef", "other"];
const TOPICS = ["arrays", "strings", "linked_list", "stack_queue", "trees", "graphs", "dp", "greedy", "backtracking", "binary_search", "heap", "math", "bit", "other"];
const label = (s: string) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export function DsaPanel({ userId, today }: { userId: string; today: string }) {
  const supabase = useSupabase();
  const summary = useQuery({ queryKey: ["dsaSummary", userId], queryFn: () => fetchDsaSummary(supabase) });
  const [limit, setLimit] = useState(20);
  const [fStatus, setFStatus] = useState<DsaStatus | "">("");
  const [fTopic, setFTopic] = useState("");
  const list = useQuery({
    queryKey: ["dsaList", userId, limit, fStatus, fTopic],
    queryFn: () => fetchDsaProblems(supabase, userId, { limit, status: fStatus || null, topic: fTopic || null }),
  });

  const [f, setF] = useState({ title: "", platform: "leetcode" as DsaPlatform, url: "", difficulty: "medium" as DsaDifficulty, topic: "arrays", status: "solved" as DsaStatus, day: "", minutes: "", notes: "" });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const add = useAction(createDsaArg(supabase, userId), () => {
    setF((p) => ({ ...p, title: "", url: "", minutes: "", notes: "" }));
    return "Problem logged";
  });
  const setStatus = useAction(({ id, status }: { id: string; status: DsaStatus }) => setDsaStatus(supabase, id, status), () => undefined);
  const remove = useAction((id: string) => deleteDsa(supabase, id), () => ({ kind: "info" as const, message: "Problem deleted" }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const day = f.day || today;
    const next: Record<string, string> = {};
    const t = validateRequiredText("Title", f.title, 120);
    const u = validateHttpUrl(f.url);
    const m = validateOptionalInt("Minutes", f.minutes, 1, 600);
    const n = validateOptionalText("Notes", f.notes, 500);
    if (t) next.title = t;
    if (u) next.url = u;
    if (m.error) next.minutes = m.error;
    if (n) next.notes = n;
    if (!isValidISODate(day)) next.day = "Pick a valid date";
    setErrs(next);
    if (Object.keys(next).length === 0) add.mutate({ title: f.title, platform: f.platform, url: f.url || null, difficulty: f.difficulty, topic: f.topic, status: f.status, day, minutes: m.value, notes: f.notes || null });
  }

  const totals = summarizeDsa(summary.data ?? []);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Progress">
        {summary.error ? (
          <p className="text-sm text-red-300">Could not load your summary.</p>
        ) : (
          <>
            <p className="text-4xl font-bold">{totals.solved.toLocaleString()} <span className="text-lg text-white/65">solved</span></p>
            <p className="mt-1 text-xs text-white/65">
              Easy {totals.byDifficulty.easy} · Medium {totals.byDifficulty.medium} · Hard {totals.byDifficulty.hard} · {totals.review} to review · {totals.attempted} attempted
            </p>
            {totals.solved > 0 && (
              <>
                <h3 className="mb-1 mt-4 text-xs font-semibold uppercase tracking-widest text-white/65">Least practised topics</h3>
                <p className="text-sm text-white/80">{totals.topicsByCoverage.slice(0, 4).map((t) => `${label(t.topic)} (${t.solved})`).join(", ")}</p>
              </>
            )}
            {totals.solved === 0 && <p className="mt-3 text-sm text-white/60">Log your first problem to see progress.</p>}
          </>
        )}
      </Card>

      <Card title="Log a problem">
        <form onSubmit={submit} noValidate className="grid grid-cols-2 gap-2">
          <label className="col-span-2 block text-xs text-white/65">
            Title
            <input className="input mt-1" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            {errs.title && <span className="text-red-300">{errs.title}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Platform
            <select className="input mt-1" value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value as DsaPlatform })}>
              {PLATFORMS.map((p) => <option key={p} value={p}>{label(p)}</option>)}
            </select>
          </label>
          <label className="block text-xs text-white/65">
            Topic
            <select className="input mt-1" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}>
              {TOPICS.map((p) => <option key={p} value={p}>{label(p)}</option>)}
            </select>
          </label>
          <label className="block text-xs text-white/65">
            Difficulty
            <select className="input mt-1" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value as DsaDifficulty })}>
              {(["easy", "medium", "hard"] as const).map((p) => <option key={p} value={p}>{label(p)}</option>)}
            </select>
          </label>
          <label className="block text-xs text-white/65">
            Status
            <select className="input mt-1" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as DsaStatus })}>
              {(["solved", "attempted", "review"] as const).map((p) => <option key={p} value={p}>{label(p)}</option>)}
            </select>
          </label>
          <label className="col-span-2 block text-xs text-white/65">
            Link (optional)
            <input className="input mt-1" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
            {errs.url && <span className="text-red-300">{errs.url}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Minutes (optional)
            <input className="input mt-1" inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} />
            {errs.minutes && <span className="text-red-300">{errs.minutes}</span>}
          </label>
          <label className="block text-xs text-white/65">
            Date
            <input type="date" className="input mt-1" value={f.day || today} onChange={(e) => setF({ ...f, day: e.target.value })} />
            {errs.day && <span className="text-red-300">{errs.day}</span>}
          </label>
          <label className="col-span-2 block text-xs text-white/65">
            Notes (optional)
            <input className="input mt-1" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            {errs.notes && <span className="text-red-300">{errs.notes}</span>}
          </label>
          <button className="btn col-span-2" disabled={add.isPending}>Log problem</button>
          <p className="col-span-2 text-xs text-white/55">Self-reported, so it does not earn XP.</p>
        </form>
      </Card>

      <Card title="Your problems" className="md:col-span-2">
        <div className="mb-3 flex flex-wrap gap-2">
          <select className="input !w-auto" aria-label="Filter by status" value={fStatus} onChange={(e) => { setFStatus(e.target.value as DsaStatus | ""); setLimit(20); }}>
            <option value="">All statuses</option>
            {(["solved", "attempted", "review"] as const).map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </select>
          <select className="input !w-auto" aria-label="Filter by topic" value={fTopic} onChange={(e) => { setFTopic(e.target.value); setLimit(20); }}>
            <option value="">All topics</option>
            {TOPICS.map((p) => <option key={p} value={p}>{label(p)}</option>)}
          </select>
        </div>
        {list.isLoading && <p className="text-sm text-white/65">Loading…</p>}
        {list.data?.total === 0 && <p className="text-sm text-white/60">Nothing here yet.</p>}
        <ul className="space-y-1">
          {(list.data?.rows ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm">
              {p.url ? <a className="min-w-0 flex-1 truncate text-brand-300 hover:underline" href={p.url} target="_blank" rel="noopener noreferrer">{p.title}</a> : <span className="min-w-0 flex-1 truncate">{p.title}</span>}
              <span className="text-xs text-white/60">{label(p.topic)} · {label(p.difficulty)} · {label(p.platform)} · {p.day}</span>
              <select className="input !w-auto !py-1 text-xs" aria-label={`Status of ${p.title}`} value={p.status} onChange={(e) => setStatus.mutate({ id: p.id, status: e.target.value as DsaStatus })}>
                {(["solved", "attempted", "review"] as const).map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
              <button className="text-xs text-white/60 hover:text-red-300" onClick={() => remove.mutate(p.id)}>Delete</button>
            </li>
          ))}
        </ul>
        {list.data && list.data.rows.length < list.data.total && (
          <button className="btn-ghost mt-3" onClick={() => setLimit((l) => l + 20)}>Load more ({list.data.rows.length} of {list.data.total})</button>
        )}
      </Card>
    </div>
  );
}

function createDsaArg(supabase: ReturnType<typeof useSupabase>, userId: string) {
  return (v: Parameters<typeof createDsa>[2]) => createDsa(supabase, userId, v);
}
