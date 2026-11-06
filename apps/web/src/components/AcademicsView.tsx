"use client";

import { useState } from "react";
import { DsaPanel } from "@/components/academics/DsaPanel";
import { FocusPanel } from "@/components/academics/FocusPanel";
import { PlacementPanel } from "@/components/academics/PlacementPanel";
import { PlannerPanel } from "@/components/academics/PlannerPanel";
import { PageTitle } from "@/components/ui";
import { useToday } from "@/lib/hooks";

const TABS = [
  { id: "focus", label: "Focus" },
  { id: "planner", label: "Planner" },
  { id: "dsa", label: "DSA" },
  { id: "placement", label: "Placement" },
] as const;

export function AcademicsView({ userId }: { userId: string }) {
  const { data: today } = useToday(userId);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("focus");
  if (!today) return <p className="text-white/65">Loading…</p>;
  return (
    <>
      <PageTitle title="Academics" subtitle="Focus sessions earn XP." />
      <div className="mb-4 grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-white/[0.03] p-1 sm:inline-grid sm:grid-cols-[repeat(4,7rem)]" role="tablist" aria-label="Academics sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`min-h-11 rounded-xl px-2 text-sm font-medium transition ${tab === t.id ? "bg-neon-400/10 text-neon-200 shadow-[inset_0_-2px_0_0_rgb(var(--neon-400))]" : "text-white/70 hover:bg-white/10"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "focus" && <FocusPanel userId={userId} today={today} />}
      {tab === "planner" && <PlannerPanel userId={userId} today={today} />}
      {tab === "dsa" && <DsaPanel userId={userId} today={today} />}
      {tab === "placement" && <PlacementPanel userId={userId} today={today} />}
    </>
  );
}
