-- PROPOSED, NOT APPLIED. This is NOT in supabase/migrations/ and nothing runs it except supabase/tests/proposed.test.ts,
-- which applies it to a throwaway test database to prove it works. Applying it to a real project needs your approval.
--
-- Fixes three verified weaknesses (see the audit report):
--  1. Count-then-insert limits (active habits 20, active goals 50, per-day and per-user row limits, routine steps 20,
--     workouts 10/day) can be exceeded by simultaneous requests, because two transactions both count before either inserts.
--     Fix: take a per-user advisory lock before counting (the same technique award_xp already uses). The lock is released at
--     the end of the transaction, so a waiting request counts AFTER the first one has committed.
--  2. The signed-in role still holds TRUNCATE, REFERENCES and TRIGGER on goals, profiles, daily_steps and xp_events.
--     TRUNCATE ignores row-level security. PostgREST cannot issue it, so it is not reachable through the API today.
--  3. award_xp sums a user's last 24h of XP by (user_id, source, created_at) but only user_id is indexed.
--
-- No data is changed or removed. Every statement is idempotent. Function bodies are the existing ones plus the lock line.

-- 1a. active habits / goals
create or replace function public.enforce_active_habit_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('habit_cap:' || new.user_id::text, 0));
  if new.archived_at is null and (
    select count(*) from public.habits
    where user_id = new.user_id and archived_at is null and id <> new.id
  ) >= 20 then
    raise exception 'Active habit limit (20) reached' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.enforce_active_goal_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('goal_cap:' || new.user_id::text, 0));
  if (select count(*) from public.goals where user_id = new.user_id and completed_at is null) >= 50 then
    raise exception 'Active goal limit (50) reached' using errcode = '23514';
  end if;
  return new;
end $$;

-- 1b. generic per-day and per-user row limits
create or replace function public.enforce_daily_row_limit() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || new.user_id::text || ':' || new.day::text, 0));
  execute format('select count(*) from public.%I where user_id = $1 and day = $2', tg_table_name)
    into n using new.user_id, new.day;
  if n >= tg_argv[0]::integer then
    raise exception 'daily limit of % entries reached', tg_argv[0] using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.enforce_user_row_limit() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || new.user_id::text, 0));
  execute format('select count(*) from public.%I where user_id = $1 and (%s)', tg_table_name, coalesce(tg_argv[1], 'true'))
    into n using new.user_id;
  if n >= tg_argv[0]::integer then
    raise exception 'limit of % reached', tg_argv[0] using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.enforce_steps_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('routine_steps:' || new.routine_id::text, 0));
  if (select count(*) from public.routine_steps where routine_id = new.routine_id) >= 20 then
    raise exception 'a routine can have at most 20 steps' using errcode = '23514';
  end if;
  return new;
end $$;

-- 1c. workouts per day (checked inside the function, so the lock goes there)
create or replace function public.log_workout(
  p_kind text, p_title text, p_duration_min integer, p_notes text default null, p_day date default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date;
  d date;
  wid uuid;
  awarded integer := 0;
  n integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  today := public.user_today(uid);
  d := coalesce(p_day, today);
  if d > today or d < today - 30 then raise exception 'date is out of range' using errcode = '22008'; end if;

  perform pg_advisory_xact_lock(hashtextextended('workouts:' || uid::text || ':' || d::text, 0));
  select count(*) into n from public.workouts where user_id = uid and day = d;
  if n >= 10 then raise exception 'daily limit of 10 workouts reached' using errcode = '23514'; end if;

  insert into public.workouts (user_id, day, kind, title, duration_min, notes)
  values (uid, d, p_kind, trim(p_title), p_duration_min, nullif(trim(coalesce(p_notes, '')), ''))
  returning id into wid;

  if d = today and p_duration_min >= 10 then
    awarded := public.award_xp(uid, 'workout', null, null, wid);
  end if;
  return jsonb_build_object('workout_id', wid, 'xp_awarded', awarded, 'day', d);
end $$;

-- 2. defence in depth: the API role never needs these
revoke truncate, references, trigger on public.goals, public.profiles, public.daily_steps, public.xp_events from authenticated;

-- 3. supports the 24-hour XP cap query in award_xp
create index if not exists xp_events_user_source_created_idx on public.xp_events (user_id, source, created_at desc);
