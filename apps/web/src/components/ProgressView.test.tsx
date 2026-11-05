import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const claimChallenge = vi.fn();
vi.mock("@/lib/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hooks")>()),
  useSupabase: () => ({}),
  useToday: () => ({ data: "2026-03-10" }),
}));
vi.mock("@levelup/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@levelup/shared")>()),
  claimChallenge: (...a: unknown[]) => claimChallenge(...a),
  unlockAndDescribeAchievements: vi.fn().mockResolvedValue([]),
  fetchDailyActivity: vi.fn().mockResolvedValue([]),
  fetchAchievements: vi.fn().mockResolvedValue([
    { key: "first_habit", title: "First step", description: "Complete a habit.", threshold: 1, value: 1, unlocked_at: "2026-03-01T00:00:00Z" },
    { key: "habits_100", title: "Habit machine", description: "Complete 100 habits.", threshold: 100, value: 40, unlocked_at: null },
  ]),
  fetchChallenges: vi.fn().mockResolvedValue([
    { key: "week_habits", title: "Habit week", description: "d", target: 5, progress: 5, xp: 30, week_start: "2026-03-09", week_end: "2026-03-15", claimed: false },
    { key: "week_workouts", title: "Keep moving", description: "d", target: 3, progress: 1, xp: 30, week_start: "2026-03-09", week_end: "2026-03-15", claimed: false },
    { key: "week_focus", title: "Deep focus", description: "d", target: 150, progress: 150, xp: 30, week_start: "2026-03-09", week_end: "2026-03-15", claimed: true },
  ]),
}));

import { ProgressView } from "./ProgressView";

const wrap = (ui: ReactNode) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
);
// Waits for the (mocked) data to load before looking for the card.
const challenge = async (title: string) => (await screen.findByText(title, { selector: "h3" })).parentElement!;

beforeEach(() => claimChallenge.mockReset());

describe("ProgressView challenges", () => {
  it("only a completed, unclaimed challenge can be claimed", async () => {
    render(wrap(<ProgressView userId="u" />));
    expect(within(await challenge("Habit week")).getByRole("button", { name: "Claim 30 XP" })).toBeEnabled();
    expect(within(await challenge("Keep moving")).getByRole("button", { name: "In progress" })).toBeDisabled();
    expect(within(await challenge("Deep focus")).getByRole("button", { name: "Claimed" })).toBeDisabled();
  });

  it("claiming calls the server with the challenge key", async () => {
    claimChallenge.mockResolvedValue({ already_claimed: false, xp_awarded: 30 });
    render(wrap(<ProgressView userId="u" />));
    await userEvent.click(within(await challenge("Habit week")).getByRole("button", { name: "Claim 30 XP" }));
    expect(claimChallenge).toHaveBeenCalledWith(expect.anything(), "week_habits");
  });

  it("shows unlocked badges with a date and locked ones with progress", async () => {
    render(wrap(<ProgressView userId="u" />));
    expect(await screen.findByText("Achievements (1 of 2)")).toBeInTheDocument();
    expect(screen.getByText(/Unlocked/)).toBeInTheDocument();
    expect(screen.getByText("40 / 100")).toBeInTheDocument();
    expect(screen.getByLabelText("Locked")).toBeInTheDocument();
  });

  it("an empty account shows a zero streak instead of invented data", async () => {
    render(wrap(<ProgressView userId="u" />));
    const section = (await screen.findByText("Activity streak", { selector: "h2" })).closest("section")!;
    expect(await within(section).findByText("0")).toBeInTheDocument(); // appears once the activity query has resolved
  });
});
