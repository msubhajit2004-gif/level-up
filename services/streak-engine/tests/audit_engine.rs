//! Audit tests for the pure penalty rules: duplicates, ordering, boundaries, dates, concurrency, limits.

use streak_engine::engine::*;

fn habit(id: &str) -> Habit {
    Habit { id: id.into(), title: format!("Habit {id}") }
}
fn comps(id: &str, days: &[&str]) -> Vec<Completion> {
    days.iter().map(|d| Completion { habit_id: id.into(), day: (*d).into() }).collect()
}
fn input(today: &str, habits: Vec<Habit>, completions: Vec<Completion>, goals: Vec<Goal>) -> Input {
    Input { today: today.into(), habits, completions, goals }
}
fn cat(mut a: Vec<Completion>, b: Vec<Completion>) -> Vec<Completion> {
    a.extend(b);
    a
}
fn goals_due(n: usize, date: &str) -> Vec<Goal> {
    (0..n).map(|i| Goal { id: format!("g{i}"), title: format!("G{i}"), target_date: Some(date.into()), completed_at: None }).collect()
}
fn json(o: &Output) -> String {
    serde_json::to_string(o).unwrap()
}

#[test]
fn hostile_date_strings_error_instead_of_panicking() {
    for bad in [
        "", "2026", "2026-1-06", "20é6-11-06", "éééé-11-06", "2026-11-é6", "2026-11-0é", "2026–11–06", "２０２６-11-06", "+026-11-06",
        "-026-11-06", " 026-11-06", "1999-12-31", "2101-01-01", "0000-00-00", "2026-00-10", "2026-04-31", "2025-02-29", "9999-99-99",
        "2026-11-0\u{0}", "\u{1F600}\u{1F600}\u{1F600}",
    ] {
        assert!(parse_day(bad).is_err(), "should reject {bad:?}");
    }
    assert!(parse_day("2000-01-01").is_ok() && parse_day("2100-12-31").is_ok());
    assert!(parse_day("2024-02-29").is_ok(), "leap day is valid");
}

#[test]
fn duplicate_habits_and_goals_are_penalised_once() {
    let days = ["2026-11-01", "2026-11-02", "2026-11-03"];
    let once = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &days), goals_due(1, "2026-11-02"))).unwrap();
    let mut goals = goals_due(1, "2026-11-02");
    goals.extend(goals_due(1, "2026-11-02")); // the same goal id twice
    let twice = evaluate(&input("2026-11-06", vec![habit("a"), habit("a")], comps("a", &days), goals)).unwrap();
    assert_eq!(json(&once), json(&twice));
    assert_eq!(twice.events.len(), 2, "one habit miss and one goal miss, not four");
}

#[test]
fn duplicate_completion_rows_change_nothing() {
    let days = ["2026-11-01", "2026-11-02", "2026-11-03"];
    let mut doubled = comps("a", &days);
    doubled.extend(comps("a", &days));
    let a = evaluate(&input("2026-11-06", vec![habit("a")], comps("a", &days), vec![])).unwrap();
    let b = evaluate(&input("2026-11-06", vec![habit("a")], doubled, vec![])).unwrap();
    assert_eq!(json(&a), json(&b));
}

#[test]
fn completions_of_unsent_or_archived_habits_earn_no_recovery_and_cost_nothing() {
    let mut c = comps("archived", &["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]);
    c.extend(comps("a", &["2026-11-05"]));
    let o = evaluate(&input("2026-11-06", vec![habit("a")], c, goals_due(1, "2026-11-02"))).unwrap();
    assert_eq!(o.recovery, 1, "only the sent habit's active day counts");
    assert_eq!(o.gross_penalties, GOAL_PENALTY, "the archived habit's broken run is not penalised");
}

#[test]
fn result_does_not_depend_on_input_order() {
    let days = ["2026-10-28", "2026-10-29", "2026-10-30", "2026-11-02", "2026-11-03", "2026-11-04"];
    let fwd_c = cat(comps("a", &days), comps("b", &days[..4]));
    let fwd = evaluate(&input("2026-11-06", vec![habit("a"), habit("b")], fwd_c, goals_due(2, "2026-11-01"))).unwrap();
    let mut c = cat(comps("a", &days), comps("b", &days[..4]));
    c.reverse();
    let mut g = goals_due(2, "2026-11-01");
    g.reverse();
    let rev = evaluate(&input("2026-11-06", vec![habit("b"), habit("a")], c, g)).unwrap();
    assert_eq!(json(&fwd), json(&rev));
}

#[test]
fn repeated_calls_give_identical_answers_and_never_accumulate() {
    let i = input("2026-11-06", vec![habit("a")], comps("a", &["2026-11-01", "2026-11-02", "2026-11-03"]), goals_due(2, "2026-11-02"));
    let first = json(&evaluate(&i).unwrap());
    for _ in 0..1000 {
        assert_eq!(json(&evaluate(&i).unwrap()), first);
    }
}

#[test]
fn concurrent_evaluation_is_consistent() {
    let c = cat(comps("a", &["2026-11-01", "2026-11-02", "2026-11-03"]), comps("b", &["2026-11-02", "2026-11-03", "2026-11-04"]));
    let i = input("2026-11-06", vec![habit("a"), habit("b")], c, goals_due(3, "2026-11-02"));
    let expected = json(&evaluate(&i).unwrap());
    std::thread::scope(|s| {
        let handles: Vec<_> = (0..16).map(|_| s.spawn(|| (0..300).all(|_| json(&evaluate(&i).unwrap()) == expected))).collect();
        for h in handles {
            assert!(h.join().unwrap(), "a concurrent run disagreed");
        }
    });
}

#[test]
fn exact_threshold_boundaries() {
    // Each missed goal is 10 points; each completion on a distinct finished day earns 1 back.
    let active = |n: usize| -> Vec<Completion> {
        (0..n).map(|k| Completion { habit_id: "a".into(), day: format_day(parse_day("2026-11-05").unwrap() - 2 * k as i64) }).collect()
    };
    let run = |goals: usize, active_days: usize| evaluate(&input("2026-11-06", vec![habit("a")], active(active_days), goals_due(goals, "2026-11-03"))).unwrap();
    let o = run(3, 3); // 30 - 3 = 27
    assert_eq!((o.penalty_points, o.at_risk, o.level_down), (27, false, false));
    let o = run(3, 2); // 28: at risk starts
    assert_eq!((o.penalty_points, o.at_risk, o.level_down), (28, true, false));
    let o = run(4, 1); // 39: one short of Level Down
    assert_eq!((o.penalty_points, o.at_risk, o.level_down), (39, true, false));
    let o = run(4, 0); // 40: Level Down
    assert_eq!((o.penalty_points, o.at_risk, o.level_down), (40, false, true));
}

#[test]
fn level_down_clears_by_itself_as_misses_age_out() {
    let goals = || goals_due(4, "2026-11-03");
    assert!(evaluate(&input("2026-11-06", vec![], vec![], goals())).unwrap().level_down);
    // The window is the 14 finished days before today. On 2026-11-17 it starts 11-03, so the goals still count...
    assert!(evaluate(&input("2026-11-17", vec![], vec![], goals())).unwrap().level_down);
    // ...and on 2026-11-18 it starts 11-04: the misses have aged out and Level Up returns with no action by the user.
    let o = evaluate(&input("2026-11-18", vec![], vec![], goals())).unwrap();
    assert_eq!((o.penalty_points, o.level_down, o.at_risk), (0, false, false));
}

#[test]
fn recovering_by_completing_a_goal_lifts_the_penalty() {
    let open = goals_due(4, "2026-11-03");
    assert!(evaluate(&input("2026-11-06", vec![], vec![], open)).unwrap().level_down);
    let mut done = goals_due(4, "2026-11-03");
    for g in &mut done {
        g.completed_at = Some("2026-11-05T10:00:00Z".into());
    }
    assert_eq!(evaluate(&input("2026-11-06", vec![], vec![], done)).unwrap().penalty_points, 0);
}

#[test]
fn penalties_are_bounded_even_for_the_largest_accepted_request() {
    // The most the limits allow: 200 habits that each skip every fourth day of the window.
    let habits: Vec<Habit> = (0..MAX_HABITS).map(|i| Habit { id: format!("h{i}"), title: format!("H{i}") }).collect();
    let start = parse_day("2026-10-20").unwrap();
    let mut c = Vec::new();
    for h in &habits {
        for k in 0..(WINDOW_DAYS + 1) {
            if k % 4 != 3 {
                c.push(Completion { habit_id: h.id.clone(), day: format_day(start + k) });
            }
        }
    }
    assert!(c.len() <= MAX_COMPLETIONS);
    let started = std::time::Instant::now();
    let o = evaluate(&input("2026-11-06", habits, c, goals_due(MAX_GOALS, "2026-11-01"))).unwrap();
    assert!(started.elapsed().as_millis() < 2000, "too slow: {:?}", started.elapsed());
    assert!(o.gross_penalties < 100_000, "no overflow");
    assert!(o.level_down);
}

#[test]
fn dates_across_month_year_and_leap_boundaries() {
    // A streak that straddles New Year's Eve, judged on Jan 4.
    let c = comps("a", &["2025-12-29", "2025-12-30", "2025-12-31", "2026-01-01"]);
    let o = evaluate(&input("2026-01-04", vec![habit("a")], c, vec![])).unwrap();
    assert_eq!(o.events.len(), 1);
    assert_eq!(o.events[0].day, "2026-01-02");
    assert_eq!(o.events[0].detail, "4-day streak broken");
    // Across Feb 29 in a leap year.
    let c = comps("a", &["2024-02-27", "2024-02-28", "2024-02-29"]);
    let o = evaluate(&input("2024-03-05", vec![habit("a")], c, vec![])).unwrap();
    assert_eq!(o.events[0].day, "2024-03-01");
    // The same stretch in a non-leap year: Mar 1 follows Feb 28 directly.
    let c = comps("a", &["2025-02-26", "2025-02-27", "2025-02-28"]);
    let o = evaluate(&input("2025-03-05", vec![habit("a")], c, vec![])).unwrap();
    assert_eq!(o.events[0].day, "2025-03-01");
}

#[test]
fn timestamps_around_midnight_are_just_dates() {
    // The caller sends its local date. A completion stamped late on day D and one early on D+1 are different days.
    let c = vec![
        Completion { habit_id: "a".into(), day: "2026-11-01T23:59:59Z".into() },
        Completion { habit_id: "a".into(), day: "2026-11-02T00:00:01Z".into() },
        Completion { habit_id: "a".into(), day: "2026-11-03".into() },
    ];
    let o = evaluate(&input("2026-11-06", vec![habit("a")], c, vec![])).unwrap();
    assert_eq!(o.events[0].detail, "3-day streak broken");
}

#[test]
fn the_same_data_judged_a_day_apart_moves_only_by_the_new_day() {
    // Done through 11-04. On 11-05 the day 11-05 is unfinished: no penalty. On 11-06, 11-05 is finished and missed: a penalty.
    let c = || comps("a", &["2026-11-02", "2026-11-03", "2026-11-04"]);
    assert!(evaluate(&input("2026-11-05", vec![habit("a")], c(), vec![])).unwrap().events.is_empty());
    let o = evaluate(&input("2026-11-06", vec![habit("a")], c(), vec![])).unwrap();
    assert_eq!(o.events.len(), 1);
    assert_eq!(o.events[0].day, "2026-11-05");
}

#[test]
fn oversized_text_and_empty_ids_are_rejected() {
    let long = "x".repeat(MAX_TEXT_BYTES + 1);
    assert!(evaluate(&input("2026-11-06", vec![Habit { id: long.clone(), title: "t".into() }], vec![], vec![])).is_err());
    assert!(evaluate(&input("2026-11-06", vec![Habit { id: "a".into(), title: long }], vec![], vec![])).is_err());
    assert!(evaluate(&input("2026-11-06", vec![Habit { id: String::new(), title: "t".into() }], vec![], vec![])).is_err());
    let one_over = vec![Habit { id: "a".into(), title: "x".repeat(MAX_TEXT_BYTES) }];
    assert!(evaluate(&input("2026-11-06", one_over, vec![], vec![])).is_ok(), "exactly the limit is allowed");
}

#[test]
fn limits_apply_to_each_collection() {
    let habits: Vec<Habit> = (0..=MAX_HABITS).map(|i| habit(&format!("h{i}"))).collect();
    assert!(evaluate(&input("2026-11-06", habits, vec![], vec![])).is_err());
    assert!(evaluate(&input("2026-11-06", vec![], vec![], goals_due(MAX_GOALS + 1, "2026-11-01"))).is_err());
    assert!(evaluate(&input("2026-11-06", vec![], vec![], goals_due(MAX_GOALS, "2026-11-01"))).is_ok());
}

#[test]
fn unreadable_goal_or_completion_dates_are_skipped_not_fatal() {
    // The database accepts any `date` for a goal. One goal in year 2150 (or 1900) must not silence every other penalty.
    let mut goals = goals_due(4, "2026-11-03");
    goals.push(Goal { id: "far".into(), title: "Far".into(), target_date: Some("2150-01-01".into()), completed_at: None });
    goals.push(Goal { id: "old".into(), title: "Old".into(), target_date: Some("1900-01-01".into()), completed_at: None });
    goals.push(Goal { id: "junk".into(), title: "Junk".into(), target_date: Some("not a date".into()), completed_at: None });
    let mut c = comps("a", &["2026-11-04"]);
    c.push(Completion { habit_id: "a".into(), day: "garbage".into() });
    let o = evaluate(&input("2026-11-06", vec![habit("a")], c, goals)).unwrap();
    assert_eq!(o.skipped_records, 4);
    assert_eq!(o.gross_penalties, 4 * GOAL_PENALTY);
    assert_eq!(o.penalty_points, 4 * GOAL_PENALTY - 1, "the readable goals still count, minus one active day");
    assert!(o.at_risk && !o.level_down);
    // `today` itself must still be valid: that is a caller bug, not data to tolerate.
    assert!(evaluate(&input("2150-01-01", vec![], vec![], vec![])).is_err());
}
