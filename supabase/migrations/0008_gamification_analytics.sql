-- LEVEL UP: Phase 7. Achievements, weekly challenges, analytics aggregates, account deletion. Run after 0001-0007.
--
--  * Achievements are BADGES ONLY (no XP), derived from rows the server already holds, unlocked idempotently by the server.
--  * Weekly challenges count ONLY activity that already earned XP (rows linked to xp_events), so a challenge can never
--    exceed what the per-source caps allowed. Maximum challenge XP: 3 challenges x 30 XP = 90 XP per week.
--  * Analytics are SQL aggregates in the user's timezone (no client sums over capped selects).
--  * Steps, water, sleep and other self-reported logs are never challenge inputs.

-- ================================================================ XP: one more source link
insert into public.xp_rules (source, amount, daily_cap) values ('challenge', 30, 90);

create table public.challenges (
  key text primary key,
  title text not null,
  description text not null,
  metric text not null check (metric in ('habit_days', 'workouts', 'focus_minutes')),
  target integer not null check (target > 0),
  sort smallint not null
);
insert into public.challenges (key, title, description, metric, target, sort) values
  ('week_habits', 'Habit week', 'Complete habits (and earn XP for them) on 5 different days this week.', 'habit_days', 5, 1),
  ('week_workouts', 'Keep moving', 'Log 3 workouts of 10+ minutes that earned XP this week.', 'workouts', 3, 2),
  ('week_focus', 'Deep focus', 'Finish focus sessions that earned XP totalling 150 minutes this week.', 'focus_minutes', 150, 3);

create table public.challenge_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  challenge_key text not null references public.challenges(key),
  week_start date not null,
  claimed_at timestamptz not null default now(),
  unique (user_id, challenge_key, week_start)
);

alter table public.xp_events add column challenge_claim_id uuid unique references public.challenge_claims(id) on delete cascade;

drop function public.award_xp(uuid, text, uuid, uuid, uuid, uuid);
create or replace function public.award_xp(
  p_user uuid, p_source text,
  p_habit_completion_id uuid default null, p_goal_id uuid default null, p_workout_id uuid default null,
  p_focus_session_id uuid default null, p_challenge_claim_id uuid default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r public.xp_rules;
  earned integer;
  ins uuid;
begin
  select * into r from public.xp_rules where source = p_source;
  if not found then raise exception 'unknown xp source: %', p_source; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_source, 0));

  select coalesce(sum(amount), 0) into earned from public.xp_events
  where user_id = p_user and source = p_source and created_at > now() - interval '24 hours';
  if earned + r.amount > r.daily_cap then return 0; end if;

  insert into public.xp_events (user_id, amount, source, habit_completion_id, goal_id, workout_id, focus_session_id, challenge_claim_id)
  values (p_user, r.amount, p_source, p_habit_completion_id, p_goal_id, p_workout_id, p_focus_session_id, p_challenge_claim_id)
  on conflict do nothing
  returning id into ins;

  return case when ins is null then 0 else r.amount end;
end $$;
revoke all on function public.award_xp(uuid, text, uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ================================================================ weekly challenges
alter table public.challenges enable row level security;
alter table public.challenge_claims enable row level security;
create policy "challenges read" on public.challenges for select to authenticated using (true);
create policy "claims select own" on public.challenge_claims for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.challenges, public.challenge_claims from anon, authenticated;
grant select on public.challenges, public.challenge_claims to authenticated;

-- Monday of the user's current local week.
create or replace function public.challenge_week(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select date_trunc('week', now() at time zone coalesce((select timezone from public.profiles where id = p_user), 'UTC'))::date
$$;

-- Progress counts only rows that earned XP, so it can never exceed what the XP caps allowed.
create or replace function public.challenge_progress(p_user uuid, p_metric text, p_week date) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  tz text := coalesce((select timezone from public.profiles where id = p_user), 'UTC');
  v integer;
begin
  if p_metric = 'habit_days' then
    select count(distinct hc.day) into v
    from public.habit_completions hc join public.xp_events x on x.habit_completion_id = hc.id
    where hc.user_id = p_user and hc.day between p_week and p_week + 6;
  elsif p_metric = 'workouts' then
    select count(*) into v
    from public.workouts w join public.xp_events x on x.workout_id = w.id
    where w.user_id = p_user and w.day between p_week and p_week + 6;
  elsif p_metric = 'focus_minutes' then
    select coalesce(sum(s.credited_minutes), 0) into v
    from public.focus_sessions s join public.xp_events x on x.focus_session_id = s.id
    where s.user_id = p_user and (s.completed_at at time zone tz)::date between p_week and p_week + 6;
  else
    v := 0;
  end if;
  return coalesce(v, 0);
end $$;

create or replace function public.get_challenges() returns table (
  key text, title text, description text, target integer, progress integer, xp integer,
  week_start date, week_end date, claimed boolean
)
language sql stable security definer set search_path = '' as $$
  select c.key, c.title, c.description, c.target,
         public.challenge_progress(auth.uid(), c.metric, public.challenge_week(auth.uid())),
         (select amount from public.xp_rules where source = 'challenge'),
         public.challenge_week(auth.uid()), public.challenge_week(auth.uid()) + 6,
         exists (select 1 from public.challenge_claims cl
                 where cl.user_id = auth.uid() and cl.challenge_key = c.key and cl.week_start = public.challenge_week(auth.uid()))
  from public.challenges c
  order by c.sort
$$;

create or replace function public.claim_challenge(p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  c public.challenges;
  wk date;
  cid uuid;
  awarded integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into c from public.challenges where key = p_key;
  if not found then raise exception 'challenge not found' using errcode = 'P0002'; end if;

  wk := public.challenge_week(uid);
  if public.challenge_progress(uid, c.metric, wk) < c.target then
    raise exception 'This challenge is not complete yet' using errcode = '55000';
  end if;

  insert into public.challenge_claims (user_id, challenge_key, week_start) values (uid, c.key, wk)
  on conflict (user_id, challenge_key, week_start) do nothing
  returning id into cid;
  if cid is null then
    return jsonb_build_object('already_claimed', true, 'xp_awarded', 0);
  end if;

  awarded := public.award_xp(uid, 'challenge', null, null, null, null, cid);
  return jsonb_build_object('already_claimed', false, 'xp_awarded', awarded);
end $$;

-- ================================================================ achievements (badges only)
create table public.achievements (
  key text primary key,
  title text not null,
  description text not null,
  metric text not null,
  threshold integer not null check (threshold > 0),
  sort smallint not null
);
insert into public.achievements (key, title, description, metric, threshold, sort) values
  ('first_habit', 'First step', 'Complete a habit.', 'habit_completions', 1, 1),
  ('habits_100', 'Habit machine', 'Complete 100 habits.', 'habit_completions', 100, 2),
  ('streak_7', 'One week strong', 'Keep a habit going 7 days in a row.', 'longest_habit_streak', 7, 3),
  ('streak_30', 'Unbreakable', 'Keep a habit going 30 days in a row.', 'longest_habit_streak', 30, 4),
  ('first_workout', 'Warm-up', 'Log a workout.', 'workouts', 1, 5),
  ('workouts_25', 'Regular', 'Log 25 workouts.', 'workouts', 25, 6),
  ('first_focus', 'In the zone', 'Finish a focus session that earned XP.', 'focus_sessions', 1, 7),
  ('focus_10h', 'Ten hours deep', 'Focus for 10 hours in total.', 'focus_minutes', 600, 8),
  ('focus_50h', 'Scholar', 'Focus for 50 hours in total.', 'focus_minutes', 3000, 9),
  ('first_goal', 'Goal getter', 'Complete a goal.', 'goals_completed', 1, 10),
  ('goals_10', 'Closer', 'Complete 10 goals.', 'goals_completed', 10, 11),
  ('xp_400', 'Level 3', 'Reach LIFE LEVEL 3 (400 XP).', 'total_xp', 400, 12),
  ('xp_1600', 'Level 5', 'Reach LIFE LEVEL 5 (1,600 XP).', 'total_xp', 1600, 13),
  ('xp_8100', 'Level 10', 'Reach LIFE LEVEL 10 (8,100 XP).', 'total_xp', 8100, 14),
  ('meals_100', 'Food diarist', 'Log 100 foods.', 'meals', 100, 15),
  ('weigh_ins_30', 'On the scale', 'Log 30 weigh-ins.', 'weigh_ins', 30, 16),
  ('body_level_2', 'Body level 2', 'Unlock a verified weight milestone.', 'body_milestones', 1, 17),
  ('body_level_5', 'Body level 5', 'Unlock 4 verified weight milestones.', 'body_milestones', 4, 18),
  ('dsa_50', 'Problem solver', 'Solve 50 DSA problems.', 'dsa_solved', 50, 19),
  ('journal_7', 'Dear diary', 'Write journal entries on 7 different days.', 'journal_days', 7, 20),
  ('mood_14', 'Checking in', 'Log your mood on 14 different days.', 'mood_days', 14, 21),
  ('sleep_14', 'Sleep tracker', 'Log 14 nights of sleep.', 'sleep_nights', 14, 22),
  ('challenge_1', 'Challenger', 'Claim a weekly challenge.', 'challenges_claimed', 1, 23),
  ('challenge_10', 'Challenge champion', 'Claim 10 weekly challenges.', 'challenges_claimed', 10, 24);

create table public.user_achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null references public.achievements(key),
  unlocked_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;
create policy "achievements read" on public.achievements for select to authenticated using (true);
create policy "user achievements select own" on public.user_achievements for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.achievements, public.user_achievements from anon, authenticated;
grant select on public.achievements, public.user_achievements to authenticated;

-- Every metric is derived from rows the server holds. Longest streak = longest run of consecutive days for any one habit.
create or replace function public.achievement_metrics(p_user uuid) returns table (metric text, value bigint)
language sql stable security definer set search_path = '' as $$
  select 'habit_completions', count(*) from public.habit_completions where user_id = p_user
  union all
  select 'longest_habit_streak', coalesce(max(len), 0) from (
    select count(*) as len from (
      select habit_id, day - (row_number() over (partition by habit_id order by day))::integer as grp
      from public.habit_completions where user_id = p_user
    ) t group by habit_id, grp
  ) s
  union all select 'workouts', count(*) from public.workouts where user_id = p_user
  union all select 'focus_sessions', count(*) from public.focus_sessions s
    join public.xp_events x on x.focus_session_id = s.id where s.user_id = p_user
  union all select 'focus_minutes', coalesce(sum(credited_minutes), 0) from public.focus_sessions where user_id = p_user and completed_at is not null
  union all select 'goals_completed', count(*) from public.goals where user_id = p_user and completed_at is not null
  union all select 'total_xp', coalesce(sum(amount), 0) from public.xp_events where user_id = p_user
  union all select 'meals', count(*) from public.meal_logs where user_id = p_user
  union all select 'weigh_ins', count(*) from public.weight_logs where user_id = p_user
  union all select 'body_milestones', count(*) from public.body_milestones m
    join public.body_goals g on g.id = m.goal_id where m.user_id = p_user and g.archived_at is null
  union all select 'dsa_solved', count(*) from public.dsa_problems where user_id = p_user and status = 'solved'
  union all select 'journal_days', count(distinct day) from public.journal_entries where user_id = p_user
  union all select 'mood_days', count(distinct day) from public.mood_logs where user_id = p_user
  union all select 'sleep_nights', count(*) from public.sleep_logs where user_id = p_user
  union all select 'challenges_claimed', count(*) from public.challenge_claims where user_id = p_user
$$;

create or replace function public.get_achievements() returns table (
  key text, title text, description text, threshold integer, value bigint, unlocked_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select a.key, a.title, a.description, a.threshold, coalesce(m.value, 0), u.unlocked_at
  from public.achievements a
  left join public.achievement_metrics(auth.uid()) m on m.metric = a.metric
  left join public.user_achievements u on u.key = a.key and u.user_id = auth.uid()
  order by a.sort
$$;

-- Unlocks everything now earned and returns the keys that are NEW. Idempotent: calling it again returns nothing.
create or replace function public.refresh_achievements() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  res text[];
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  with m as (select * from public.achievement_metrics(uid)),
  ins as (
    insert into public.user_achievements (user_id, key)
    select uid, a.key from public.achievements a join m on m.metric = a.metric where m.value >= a.threshold
    on conflict do nothing
    returning key
  )
  select coalesce(array_agg(key order by key), '{}') into res from ins;
  return res;
end $$;

-- ================================================================ analytics (per local day, bounded to 180 days)
create or replace function public.get_daily_activity(p_days integer default 30) returns table (
  day date, habits_done integer, workouts integer, focus_minutes integer, meals_kcal numeric,
  water_ml integer, sleep_min integer, mood_avg numeric, steps integer, xp integer
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  tz text;
  today date;
  n integer := least(greatest(coalesce(p_days, 30), 1), 180);
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  tz := coalesce((select timezone from public.profiles where id = uid), 'UTC');
  today := public.user_today(uid);

  return query
  with days as (select (today - g)::date as d from generate_series(0, n - 1) g),
  hab as (select hc.day as d, count(*)::integer as c from public.habit_completions hc where hc.user_id = uid and hc.day > today - n group by 1),
  wk as (select w.day as d, count(*)::integer as c from public.workouts w where w.user_id = uid and w.day > today - n group by 1),
  foc as (select (s.completed_at at time zone tz)::date as d, sum(s.credited_minutes)::integer as c
          from public.focus_sessions s where s.user_id = uid and s.completed_at is not null and s.completed_at > now() - make_interval(days => n + 1) group by 1),
  ml as (select m.day as d, sum(m.kcal) as c from public.meal_logs m where m.user_id = uid and m.day > today - n group by 1),
  wt as (select w.day as d, sum(w.ml)::integer as c from public.water_logs w where w.user_id = uid and w.day > today - n group by 1),
  sl as (select s.day as d, sum(s.duration_min)::integer as c from public.sleep_logs s where s.user_id = uid and s.day > today - n group by 1),
  md as (select m.day as d, round(avg(m.mood), 2) as c from public.mood_logs m where m.user_id = uid and m.day > today - n group by 1),
  st as (select s.day as d, s.steps as c from public.daily_steps s where s.user_id = uid and s.day > today - n),
  xp as (select (x.created_at at time zone tz)::date as d, sum(x.amount)::integer as c
         from public.xp_events x where x.user_id = uid and x.created_at > now() - make_interval(days => n + 1) group by 1)
  select days.d, coalesce(hab.c, 0), coalesce(wk.c, 0), coalesce(foc.c, 0), coalesce(ml.c, 0),
         coalesce(wt.c, 0), coalesce(sl.c, 0), md.c, st.c, coalesce(xp.c, 0)
  from days
  left join hab on hab.d = days.d left join wk on wk.d = days.d left join foc on foc.d = days.d
  left join ml on ml.d = days.d left join wt on wt.d = days.d left join sl on sl.d = days.d
  left join md on md.d = days.d left join st on st.d = days.d left join xp on xp.d = days.d
  order by days.d;
end $$;

-- ================================================================ account deletion
-- Deletes ONLY the caller (never a parameter). Stored photo files are not removed by SQL, so the app deletes them
-- through the storage API first. Everything in the database cascades from auth.users.
create or replace function public.delete_my_account(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_confirm is distinct from 'DELETE MY ACCOUNT' then
    raise exception 'type DELETE MY ACCOUNT to confirm' using errcode = '22023';
  end if;
  delete from auth.users where id = uid;
end $$;

-- ================================================================ function privileges
revoke all on function public.challenge_week(uuid) from public, anon, authenticated;
revoke all on function public.challenge_progress(uuid, text, date) from public, anon, authenticated;
revoke all on function public.achievement_metrics(uuid) from public, anon, authenticated;

revoke all on function public.get_challenges() from public, anon;
revoke all on function public.claim_challenge(text) from public, anon;
revoke all on function public.get_achievements() from public, anon;
revoke all on function public.refresh_achievements() from public, anon;
revoke all on function public.get_daily_activity(integer) from public, anon;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.get_challenges() to authenticated;
grant execute on function public.claim_challenge(text) to authenticated;
grant execute on function public.get_achievements() to authenticated;
grant execute on function public.refresh_achievements() to authenticated;
grant execute on function public.get_daily_activity(integer) to authenticated;
grant execute on function public.delete_my_account(text) to authenticated;
