import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/hooks", () => ({ useSupabase: () => ({}), useToday: () => ({ data: "2026-03-10" }) }));
vi.mock("@levelup/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@levelup/shared")>()),
  // Study minutes FAIL; everything else succeeds.
  fetchFocusMinutes: vi.fn().mockRejectedValue(new Error("boom")),
  fetchWaterDay: vi.fn().mockResolvedValue([
    { id: "1", day: "2026-03-10", ml: 500, created_at: "" },
    { id: "2", day: "2026-03-10", ml: 250, created_at: "" },
  ]),
  fetchWaterGoal: vi.fn().mockResolvedValue(3000),
  fetchSleep: vi.fn().mockResolvedValue([{ id: "s", day: "2026-03-10", slept_at: "", woke_at: "", quality: 4, duration_min: 450 }]),
  fetchMoodByDay: vi.fn().mockResolvedValue([]),
}));

import { TodayStrip } from "./TodayStrip";

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);
const card = (title: string) => screen.getByText(title, { selector: "h2" }).closest("section")!;

describe("TodayStrip isolates failures", () => {
  it("one failing query only affects its own card", async () => {
    render(wrap(<TodayStrip userId="u" />));
    expect(await within(card("Study today")).findByText("Unavailable right now.")).toBeInTheDocument();
    // The other cards still render their data.
    expect(await within(card("Water")).findByText("750")).toBeInTheDocument();
    expect(within(card("Water")).getByText("of 3,000 ml")).toBeInTheDocument();
    expect(await within(card("Last sleep")).findByText("7h 30m")).toBeInTheDocument();
    expect(await within(card("Mood today")).findByText("No check-in yet")).toBeInTheDocument();
    expect(screen.getAllByText("Unavailable right now.")).toHaveLength(1);
  });
});
