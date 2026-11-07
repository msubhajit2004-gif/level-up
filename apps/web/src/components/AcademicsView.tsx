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
  if (!today) return <p className="text-ink-2">Loading…</p>;
  return (
    <>
      <PageTitle title="Academics" subtitle="Focus sessions earn XP." />
      <div className="mb-4 grid grid-cols-4 border-b border-white/10 sm:inline-grid sm:grid-cols-[repeat(4,7rem)]" role="tablist" aria-label="Academics sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px min-h-11 border-b-2 px-2 text-sm font-medium transition-colors ${tab === t.id ? "border-neon-400 text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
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
