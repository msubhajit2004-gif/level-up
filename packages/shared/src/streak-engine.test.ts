import { describe, expect, it } from "vitest";
import {
  evaluateStreakPenalties,
  formatDay,
  parseDay,
  daysFromCivil,
  HABIT_BASE,
  HABIT_STREAK_CAP,
  GOAL_PENALTY,
  MAX_COMPLETIONS,
} from "./streak-engine";

function habit(id: string) {
  return { id, title: `Habit ${id}` };
}

function comps(id: string, days: string[]) {
  return days.map((day) => ({ habit_id: id, day }));
}

function input(
  today: string,
  habits: { id: string; title: string }[] = [],
  completions: { habit_id: string; day: string }[] = [],
  goals: { id: string; title: string; target_date?: string | null; completed_at?: string | null }[] = []
) {
  return { today, habits, completions, goals };
}

describe("streak engine date calculations", () => {
  it("dates round trip and reject garbage", () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(formatDay(0)).toBe("1970-01-01");
    expect(formatDay(parseDay("2026-11-06"))).toBe("2026-11-06");
    expect(parseDay("2026-11-07") - parseDay("2026-11-06")).toBe(1);
    expect(formatDay(parseDay("2024-02-29") + 1)).toBe("2024-03-01");
    expect(parseDay("2026-11-06T10:00:00Z")).toBe(parseDay("2026-11-06"));

    expect(() => parseDay("2026-02-30")).toThrow();
    expect(() => parseDay("2026-13-01")).toThrow();
    expect(() => parseDay("nope")).toThrow();
    expect(() => parseDay("2026/11/06")).toThrow();
  });
});

describe("streak penalty rules", () => {
  it("nothing sent means no penalty", () => {
    const o = evaluateStreakPenalties(input("2026-11-06"));
    expect(o.penalty_points).toBe(0);
    expect(o.level_down).toBe(false);
    expect(o.at_risk).toBe(false);
    expect(o.events).toHaveLength(0);
  });

  it("broken streak costs base plus length", () => {
    // done 11-01..11-03, missed 11-04: a 3-day streak broke on 11-04
    const c = comps("a", ["2026-11-01", "2026-11-02", "2026-11-03"]);
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], c));
    expect(o.events).toHaveLength(1);
    expect(o.events[0].day).toBe("2026-11-04");
    expect(o.events[0].points).toBe(HABIT_BASE + 3);
    expect(o.gross_penalties).toBe(HABIT_BASE + 3);
    expect(o.recovery).toBe(3); // three active days
    expect(o.penalty_points).toBe(2);
  });

  it("short runs are noise and cost nothing", () => {
    // A 2-day run that stops is below HABIT_MIN_STREAK
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], comps("a", ["2026-11-01", "2026-11-02"])));
    expect(o.events).toHaveLength(0);
  });

  it("streak length is capped", () => {
    const days = Array.from({ length: 20 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);
    const o = evaluateStreakPenalties(input("2026-10-25", [habit("a")], comps("a", days)));
    expect(o.events[0].points).toBe(HABIT_BASE + HABIT_STREAK_CAP);
    expect(o.events[0].detail).toBe("20-day streak broken");
  });

  it("today is never judged", () => {
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], comps("a", ["2026-11-05"])));
    expect(o.events).toHaveLength(0);
  });

  it("a habit never done costs nothing", () => {
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")]));
    expect(o.penalty_points).toBe(0);
  });

  it("a continued streak costs nothing", () => {
    const days = Array.from({ length: 5 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], comps("a", days)));
    expect(o.events).toHaveLength(0);
  });

  it("one missed day after a streak is one event not many", () => {
    const o = evaluateStreakPenalties(
      input("2026-11-06", [habit("a")], comps("a", ["2026-11-01", "2026-11-02", "2026-11-03"]))
    );
    expect(o.events).toHaveLength(1);
    expect(o.events[0].day).toBe("2026-11-04");
  });

  it("old misses age out of the window", () => {
    const o = evaluateStreakPenalties(
      input("2026-11-06", [habit("a")], comps("a", ["2026-09-01", "2026-09-02"]))
    );
    expect(o.events).toHaveLength(0);
  });

  it("missed goal costs ten once and open or done goals cost nothing", () => {
    const goals = [
      { id: "late", title: "Late", target_date: "2026-11-02", completed_at: null },
      { id: "done", title: "Done", target_date: "2026-11-02", completed_at: "2026-11-01T09:00:00Z" },
      { id: "future", title: "Future", target_date: "2026-11-20", completed_at: null },
      { id: "today", title: "Due today", target_date: "2026-11-06", completed_at: null },
      { id: "none", title: "No date", target_date: null, completed_at: null },
      { id: "ancient", title: "Ancient", target_date: "2025-01-01", completed_at: null },
    ];
    const o = evaluateStreakPenalties(input("2026-11-06", [], [], goals));
    expect(o.events).toHaveLength(1);
    expect(o.events[0].ref_id).toBe("late");
    expect(o.penalty_points).toBe(GOAL_PENALTY);
  });

  it("enough penalties trigger level down and recovery lowers them", () => {
    const goals = [0, 1, 2, 3].map((i) => ({
      id: `g${i}`,
      title: `G${i}`,
      target_date: "2026-11-03",
      completed_at: null,
    }));
    const o = evaluateStreakPenalties(input("2026-11-06", [], [], goals));
    expect(o.penalty_points).toBe(40);
    expect(o.level_down).toBe(true);

    const goals2 = [0, 1, 2, 3].map((i) => ({
      id: `g${i}`,
      title: `G${i}`,
      target_date: "2026-11-03",
      completed_at: null,
    }));
    const c = comps("a", ["2026-11-04", "2026-11-05"]);
    const o2 = evaluateStreakPenalties(input("2026-11-06", [habit("a")], c, goals2));
    expect(o2.recovery).toBe(2);
    expect(o2.penalty_points).toBe(38);
    expect(o2.level_down).toBe(false);
    expect(o2.at_risk).toBe(true);
  });

  it("recovery never goes below zero", () => {
    const c = comps("a", ["2026-11-04", "2026-11-05"]);
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], c));
    expect(o.penalty_points).toBe(0);
  });

  it("bad dates and oversized requests are errors", () => {
    expect(() => evaluateStreakPenalties(input("bad"))).toThrow();

    // An unreadable completion date is skipped and counted, not fatal
    const o = evaluateStreakPenalties(input("2026-11-06", [habit("a")], comps("a", ["xx"])));
    expect(o.skipped_records).toBe(1);

    const many = Array.from({ length: MAX_COMPLETIONS + 1 }, () => ({
      habit_id: "a",
      day: "2026-11-01",
    }));
    expect(() => evaluateStreakPenalties(input("2026-11-06", [], many))).toThrow();
  });
});
