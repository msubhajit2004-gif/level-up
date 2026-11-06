import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HabitStatus } from "@levelup/shared";

const mutate = vi.fn().mockResolvedValue(null);
vi.mock("@/lib/hooks", () => ({ useHabitToggle: () => ({ mutateAsync: mutate, isPending: false }) }));

import { HabitList } from "./HabitList";

const habit = (id: string, title: string, doneToday: boolean, streak: number): HabitStatus => ({
  habit: { id, user_id: "u", title, created_at: "", archived_at: null },
  doneToday,
  streak,
});

beforeEach(() => mutate.mockClear());

describe("HabitList", () => {
  it("shows each habit with its state and streak", () => {
    render(<HabitList habits={[habit("a", "Read", false, 0), habit("b", "Gym", true, 3)]} />);
    expect(screen.getByRole("checkbox", { name: "Complete Read" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("checkbox", { name: "Undo Gym" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("3-day streak")).toBeInTheDocument();
    expect(screen.getByText("no streak")).toBeInTheDocument();
  });

  it("completes an open habit and undoes a finished one", async () => {
    render(<HabitList habits={[habit("a", "Read", false, 0), habit("b", "Gym", true, 3)]} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Complete Read" }));
    expect(mutate).toHaveBeenLastCalledWith({ habitId: "a", done: false });
    await userEvent.click(screen.getByRole("checkbox", { name: "Undo Gym" }));
    expect(mutate).toHaveBeenLastCalledWith({ habitId: "b", done: true });
  });

  it("only offers Archive when a handler is given", async () => {
    const onArchive = vi.fn();
    const { rerender } = render(<HabitList habits={[habit("a", "Read", false, 0)]} />);
    expect(screen.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    rerender(<HabitList habits={[habit("a", "Read", false, 0)]} onArchive={onArchive} />);
    await userEvent.click(screen.getByRole("button", { name: "Archive" }));
    expect(onArchive).toHaveBeenCalledWith("a");
  });
});
