//! The streak / goal penalty rules. Pure functions: no I/O, no clock, no storage.
//!
//! Penalty points are DERIVED on every call from the habits, completions and goals the caller sends, over a rolling window.
//! Nothing is stored, so nothing needs a database migration, old history ages out by itself, and the same input always
//! gives the same answer.
//!
//! The rules (each one has a test below):
//! 1. `today` is the caller's local date. Today is never judged, only finished days before it.
//! 2. Window: the `WINDOW_DAYS` finished days before today.
//! 3. A habit "streak miss" on day D: the habit had run for at least `HABIT_MIN_STREAK` days ending D-1, was not done on D,
//!    and D is a finished day inside the window. It costs `HABIT_BASE + min(streak length before the miss, HABIT_STREAK_CAP)`.
//!    Breaking a 1 or 2 day run is normal habit-building noise and costs nothing, and a habit that was never done has no
//!    streak to break. Archived habits are not sent.
//! 4. A goal "miss": it has a target date inside the window, that date has passed, and it is not completed.
//!    It costs `GOAL_PENALTY` once. A goal with no target date can never be missed.
//! 5. Recovery: every finished day in the window with at least one completion earns back `RECOVERY_PER_ACTIVE_DAY`.
//! 6. points = max(0, penalties - recovery). `level_down` when points >= `LEVEL_DOWN_AT`; `at_risk` from `AT_RISK_AT`.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const WINDOW_DAYS: i64 = 14;
pub const HABIT_MIN_STREAK: u32 = 3;
pub const HABIT_BASE: u32 = 2;
pub const HABIT_STREAK_CAP: u32 = 5;
pub const GOAL_PENALTY: u32 = 10;
pub const RECOVERY_PER_ACTIVE_DAY: u32 = 1;
pub const AT_RISK_AT: u32 = 28;
pub const LEVEL_DOWN_AT: u32 = 40;

pub const MIN_YEAR: i64 = 2000;
pub const MAX_YEAR: i64 = 2100;
pub const MAX_TEXT_BYTES: usize = 200;
pub const MAX_HABITS: usize = 200;
pub const MAX_GOALS: usize = 500;
pub const MAX_COMPLETIONS: usize = 20_000;

#[derive(Debug, Deserialize)]
pub struct Habit {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Deserialize)]
pub struct Completion {
    pub habit_id: String,
    pub day: String,
}

#[derive(Debug, Deserialize)]
pub struct Goal {
    pub id: String,
    pub title: String,
    pub target_date: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct Input {
    pub today: String,
    pub habits: Vec<Habit>,
    pub completions: Vec<Completion>,
    pub goals: Vec<Goal>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Event {
    pub kind: &'static str,
    pub ref_id: String,
    pub title: String,
    pub day: String,
    pub points: u32,
    pub detail: String,
}

#[derive(Debug, Serialize)]
pub struct Output {
    pub penalty_points: u32,
    pub gross_penalties: u32,
    pub recovery: u32,
    pub level_down: bool,
    pub at_risk: bool,
    pub at_risk_at: u32,
    pub level_down_at: u32,
    pub window_days: i64,
    /// Completions and goals ignored because their date could not be read.
    pub skipped_records: u32,
    pub events: Vec<Event>,
}

// ---------------------------------------------------------------- dates (proleptic Gregorian, days since 1970-01-01)

/// Parses `YYYY-MM-DD` (extra text after the first 10 characters, like a time, is ignored). Returns days since 1970-01-01.
pub fn parse_day(s: &str) -> Result<i64, String> {
    let bad = || "bad date: expected YYYY-MM-DD".to_string();
    // Work on bytes: the first 10 must be ASCII digits and dashes, so no later slicing can land inside a multi-byte character.
    let b = s.as_bytes().get(..10).ok_or_else(bad)?;
    let digits = |r: std::ops::Range<usize>| -> Option<i64> {
        b[r].iter().try_fold(0i64, |acc, c| if c.is_ascii_digit() { Some(acc * 10 + i64::from(c - b'0')) } else { None })
    };
    if b[4] != b'-' || b[7] != b'-' {
        return Err(bad());
    }
    let (y, m, d) = (digits(0..4).ok_or_else(bad)?, digits(5..7).ok_or_else(bad)?, digits(8..10).ok_or_else(bad)?);
    if !(MIN_YEAR..=MAX_YEAR).contains(&y) || !(1..=12).contains(&m) || d < 1 || d > days_in_month(y, m) {
        return Err(bad());
    }
    Ok(days_from_civil(y, m, d))
}

fn is_leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => if is_leap(y) { 29 } else { 28 },
    }
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub fn format_day(z: i64) -> String {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}

// ---------------------------------------------------------------- engine

fn check_text(what: &str, v: &str) -> Result<(), String> {
    if v.is_empty() || v.len() > MAX_TEXT_BYTES {
        return Err(format!("{what} must be 1 to {MAX_TEXT_BYTES} bytes"));
    }
    Ok(())
}

pub fn evaluate(input: &Input) -> Result<Output, String> {
    if input.habits.len() > MAX_HABITS || input.goals.len() > MAX_GOALS || input.completions.len() > MAX_COMPLETIONS {
        return Err("too much data in one request".into());
    }
    for h in &input.habits {
        check_text("habit id", &h.id)?;
        check_text("habit title", &h.title)?;
    }
    for g in &input.goals {
        check_text("goal id", &g.id)?;
        check_text("goal title", &g.title)?;
    }
    for c in &input.completions {
        check_text("completion habit_id", &c.habit_id)?;
    }
    let today = parse_day(&input.today)?;
    let first = today - WINDOW_DAYS;
    let last = today - 1; // today is not finished yet

    // The same habit or goal sent twice is one habit or goal: it must not be penalised twice.
    let mut seen_habits: HashSet<&str> = HashSet::new();
    let habits: Vec<&Habit> = input.habits.iter().filter(|h| seen_habits.insert(h.id.as_str())).collect();
    let mut seen_goals: HashSet<&str> = HashSet::new();
    let goals: Vec<&Goal> = input.goals.iter().filter(|g| seen_goals.insert(g.id.as_str())).collect();

    let mut done: HashMap<&str, HashSet<i64>> = HashMap::new();
    let mut any_done: HashSet<i64> = HashSet::new();
    // Only `today` must be valid. A completion or goal whose date cannot be read (the database accepts any `date`, this engine
    // accepts 2000-2100) is skipped and counted instead of failing the whole request and silencing every other penalty.
    let mut skipped: u32 = 0;
    for c in &input.completions {
        let Ok(d) = parse_day(&c.day) else {
            skipped += 1;
            continue;
        };
        done.entry(c.habit_id.as_str()).or_default().insert(d);
        // Recovery only counts habits that were sent (active ones), never an archived or unknown habit.
        if (first..=last).contains(&d) && seen_habits.contains(c.habit_id.as_str()) {
            any_done.insert(d);
        }
    }

    let mut events = Vec::new();
    for h in &habits {
        let Some(days) = done.get(h.id.as_str()) else { continue };
        for d in first..=last {
            if days.contains(&d) || !days.contains(&(d - 1)) {
                continue;
            }
            // A streak was alive on d-1 and was not continued on d: count how long it had run (capped).
            let mut len = 0u32;
            while len < 400 && days.contains(&(d - 1 - len as i64)) {
                len += 1;
            }
            if len < HABIT_MIN_STREAK {
                continue;
            }
            events.push(Event {
                kind: "habit",
                ref_id: h.id.clone(),
                title: h.title.clone(),
                day: format_day(d),
                points: HABIT_BASE + len.min(HABIT_STREAK_CAP),
                detail: format!("{len}-day streak broken"),
            });
        }
    }
    for g in &goals {
        if g.completed_at.is_some() {
            continue;
        }
        let Some(t) = &g.target_date else { continue };
        let Ok(td) = parse_day(t) else {
            skipped += 1;
            continue;
        };
        if (first..=last).contains(&td) {
            events.push(Event {
                kind: "goal",
                ref_id: g.id.clone(),
                title: g.title.clone(),
                day: format_day(td),
                points: GOAL_PENALTY,
                detail: "Goal missed its target date".into(),
            });
        }
    }
    events.sort_by(|a, b| b.day.cmp(&a.day).then(b.points.cmp(&a.points)).then(a.ref_id.cmp(&b.ref_id)));

    let gross: u32 = events.iter().map(|e| e.points).sum();
    let recovery = any_done.len() as u32 * RECOVERY_PER_ACTIVE_DAY;
    let points = gross.saturating_sub(recovery);
    let level_down = points >= LEVEL_DOWN_AT;
    Ok(Output {
        penalty_points: points,
        gross_penalties: gross,
        recovery,
        level_down,
        at_risk: !level_down && points >= AT_RISK_AT,
        at_risk_at: AT_RISK_AT,
        level_down_at: LEVEL_DOWN_AT,
        window_days: WINDOW_DAYS,
        skipped_records: skipped,
        events,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn habit(id: &str) -> Habit {
        Habit { id: id.into(), title: format!("Habit {id}") }
    }
    fn comps(id: &str, days: &[&str]) -> Vec<Completion> {
        days.iter().map(|d| Completion { habit_id: id.into(), day: (*d).into() }).collect()
    }
    fn input(today: &str, habits: Vec<Habit>, completions: Vec<Completion>, goals: Vec<Goal>) -> Input {
        Input { today: today.into(), habits, completions, goals }
    }

    #[test]
    fn dates_round_trip_and_reject_garbage() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(format_day(0), "1970-01-01");
        assert_eq!(format_day(parse_day("2026-11-06").unwrap()), "2026-11-06");
        assert_eq!(parse_day("2026-11-07").unwrap() - parse_day("2026-11-06").unwrap(), 1);
        assert_eq!(format_day(parse_day("2024-02-29").unwrap() + 1), "2024-03-01");
        assert_eq!(parse_day("2026-11-06T10:00:00Z").unwrap(), parse_day("2026-11-06").unwrap());
        assert!(parse_day("2026-02-30").is_err());
        assert!(parse_day("2026-13-01").is_err());
        assert!(parse_day("nope").is_err());
        assert!(parse_day("2026/11/06").is_err());
    }

    #[test]
    fn nothing_sent_means_no_penalty() {
        let o = evaluate(&input("2026-11-06", vec![], vec![], vec![])).unwrap();
        assert_eq!(o.penalty_points, 0);
        assert!(!o.level_down && !o.at_risk && o.events.is_empty());
    }

    #[test]
    fn broken_streak_costs_base_plus_length() {
        // done 11-01..11-03, missed 11-04: a 3-day streak broke on 11-04.
        let c = comps("a", &["2026-11-01", "2026-11-02", "2026-11-03"]);
        let o = evaluate(&input("2026-11-06", vec![habit("a")], c, vec![])).unwrap();
        assert_eq!(o.events.len(), 1);
        assert_eq!(o.events[0].day, "2026-11-04");
        assert_eq!(o.events[0].points, HABIT_BASE + 3);
        assert_eq!(o.gross_penalties, HABIT_BASE + 3);
        assert_eq!(o.recovery, 3); // three active days
        assert_eq!(o.penalty_points, 2);
    }

    #[test]
    fn short_runs_are_noise_and_cost_nothing() {
        // A 2-day run that stops is below HABIT_MIN_STREAK.
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &["2026-11-01", "2026-11-02"]), vec![])).unwrap();
        assert!(o.events.is_empty());
    }

    #[test]
    fn streak_length_is_capped() {
        let days: Vec<String> = (1..=20).map(|d| format!("2026-10-{d:02}")).collect();
        let refs: Vec<&str> = days.iter().map(String::as_str).collect();
        let o = evaluate(&input("2026-10-25", vec![habit("a")], comps("a", &refs), vec![])).unwrap();
        assert_eq!(o.events[0].points, HABIT_BASE + HABIT_STREAK_CAP);
        assert_eq!(o.events[0].detail, "20-day streak broken");
    }

    #[test]
    fn today_is_never_judged() {
        // done yesterday, not yet today: the day is not over, so no miss.
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &["2026-11-05"]), vec![])).unwrap();
        assert!(o.events.is_empty());
    }

    #[test]
    fn a_habit_never_done_costs_nothing() {
        let o = evaluate(&input("2026-11-06", vec![habit("a")], vec![], vec![])).unwrap();
        assert_eq!(o.penalty_points, 0);
    }

    #[test]
    fn a_continued_streak_costs_nothing() {
        let days: Vec<String> = (1..=5).map(|d| format!("2026-11-{d:02}")).collect();
        let refs: Vec<&str> = days.iter().map(String::as_str).collect();
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &refs), vec![])).unwrap();
        assert!(o.events.is_empty());
    }

    #[test]
    fn one_missed_day_after_a_streak_is_one_event_not_many() {
        // done 11-01..11-03; then nothing. Only 11-04 is a miss; later empty days have no live streak.
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &["2026-11-01", "2026-11-02", "2026-11-03"]), vec![])).unwrap();
        assert_eq!(o.events.len(), 1);
        assert_eq!(o.events[0].day, "2026-11-04");
    }

    #[test]
    fn old_misses_age_out_of_the_window() {
        // The streak broke long before the 14-day window: no penalty today.
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &["2026-09-01", "2026-09-02"]), vec![])).unwrap();
        assert!(o.events.is_empty());
    }

    #[test]
    fn missed_goal_costs_ten_once_and_open_or_done_goals_cost_nothing() {
        let goals = vec![
            Goal { id: "late".into(), title: "Late".into(), target_date: Some("2026-11-02".into()), completed_at: None },
            Goal { id: "done".into(), title: "Done".into(), target_date: Some("2026-11-02".into()), completed_at: Some("2026-11-01T09:00:00Z".into()) },
            Goal { id: "future".into(), title: "Future".into(), target_date: Some("2026-11-20".into()), completed_at: None },
            Goal { id: "today".into(), title: "Due today".into(), target_date: Some("2026-11-06".into()), completed_at: None },
            Goal { id: "none".into(), title: "No date".into(), target_date: None, completed_at: None },
            Goal { id: "ancient".into(), title: "Ancient".into(), target_date: Some("2025-01-01".into()), completed_at: None },
        ];
        let o = evaluate(&input("2026-11-06", vec![], vec![], goals)).unwrap();
        assert_eq!(o.events.len(), 1);
        assert_eq!(o.events[0].ref_id, "late");
        assert_eq!(o.penalty_points, GOAL_PENALTY);
    }

    #[test]
    fn enough_penalties_trigger_level_down_and_recovery_lowers_them() {
        let goals: Vec<Goal> = (0..4)
            .map(|i| Goal { id: format!("g{i}"), title: format!("G{i}"), target_date: Some("2026-11-03".into()), completed_at: None })
            .collect();
        let o = evaluate(&input("2026-11-06", vec![], vec![], goals)).unwrap();
        assert_eq!(o.penalty_points, 40);
        assert!(o.level_down);

        // The same goals plus two active days earn two points back and drop below the line.
        let goals: Vec<Goal> = (0..4)
            .map(|i| Goal { id: format!("g{i}"), title: format!("G{i}"), target_date: Some("2026-11-03".into()), completed_at: None })
            .collect();
        let c = comps("a", &["2026-11-04", "2026-11-05"]);
        let o = evaluate(&input("2026-11-06", vec![habit("a")], c, goals)).unwrap();
        assert_eq!(o.recovery, 2);
        assert_eq!(o.penalty_points, 38);
        assert!(!o.level_down);
        assert!(o.at_risk);
    }

    #[test]
    fn recovery_never_goes_below_zero() {
        let c = comps("a", &["2026-11-04", "2026-11-05"]);
        let o = evaluate(&input("2026-11-06", vec![habit("a")], c, vec![])).unwrap();
        assert_eq!(o.penalty_points, 0);
    }

    #[test]
    fn bad_dates_and_oversized_requests_are_errors() {
        assert!(evaluate(&input("bad", vec![], vec![], vec![])).is_err());
        // An unreadable completion date is skipped and counted, not fatal.
        let o = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &["xx"]), vec![])).unwrap();
        assert_eq!(o.skipped_records, 1);
        let many: Vec<Completion> = (0..=MAX_COMPLETIONS).map(|_| Completion { habit_id: "a".into(), day: "2026-11-01".into() }).collect();
        assert!(evaluate(&input("2026-11-06", vec![], many, vec![])).is_err());
    }
}
