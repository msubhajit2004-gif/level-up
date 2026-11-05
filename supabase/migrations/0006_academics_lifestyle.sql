-- LEVEL UP: Phase 5. Academics (planner, Pomodoro, DSA, placement), Lifestyle (sleep, water, routines),
-- Mind (mood, journal) and Self-care (skincare, haircare, grooming). Run after 0001-0005.
--
-- Principles:
--  * Only study (server-timed focus sessions) earns XP. Everything else is self-reported and earns nothing.
--  * Child rows can only reference the SAME user's parent rows: every parent has unique (id, user_id) and every child
--    uses a composite foreign key, so a cross-user reference is impossible, not merely unchecked.
--  * Logs that award nothing take a client-supplied day, validated by check_log_day and per-day row limits.

-- ---------------------------------------------------------------- generic helpers
-- Usage: execute function enforce_user_row_limit(max_rows, 'sql filter') : caps how many rows a user can have.
create or replace function public.enforce_user_row_limit() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  execute format('select count(*) from public.%I where user_id = $1 and (%s)', tg_table_name, coalesce(tg_argv[1], 'true'))
    into n using new.user_id;
  if n >= tg_argv[0]::integer then
    raise exception 'limit of % reached', tg_argv[0] using errcode = '23514';
  end if;
  return new;
end $$;

alter table public.profiles add column if not exists daily_water_goal_ml integer
  check (daily_water_goal_ml is null or daily_water_goal_ml between 500 and 10000);
grant update (daily_water_goal_ml) on public.profiles to authenticated;

-- ================================================================ ACADEMICS
create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, user_id)
);
create trigger subjects_limit before insert on public.subjects
  for each row execute function public.enforce_user_row_limit(30, 'archived_at is null');

create table public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid,
  title text not null check (char_length(title) between 1 and 120),
  due_date date,
  est_minutes integer check (est_minutes is null or est_minutes between 5 and 600),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects(id, user_id)
);
create index study_tasks_user_idx on public.study_tasks(user_id, done_at, due_date);
create trigger study_tasks_limit before insert on public.study_tasks
  for each row execute function public.enforce_user_row_limit(300, 'done_at is null');

-- Focus sessions (Pomodoro). Written ONLY by the RPCs below, timed by the server clock.
create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid,
  task_id uuid,
  planned_minutes integer not null check (planned_minutes between 5 and 120),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  abandoned_at timestamptz,
  credited_minutes integer check (credited_minutes is null or credited_minutes between 0 and 120),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects(id, user_id),
  foreign key (task_id, user_id) references public.study_tasks(id, user_id) on delete set null (task_id),
  check (not (completed_at is not null and abandoned_at is not null))
);
create index focus_sessions_user_idx on public.focus_sessions(user_id, completed_at desc);
-- At most one session in progress per user.
create unique index focus_sessions_one_active on public.focus_sessions(user_id)
  where completed_at is null and abandoned_at is null;

create table public.dsa_problems (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  platform text not null check (platform in ('leetcode', 'codeforces', 'hackerrank', 'geeksforgeeks', 'codechef', 'other')),
  url text check (url is null or (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 300)),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  topic text not null check (topic in ('arrays', 'strings', 'linked_list', 'stack_queue', 'trees', 'graphs', 'dp', 'greedy',
                                       'backtracking', 'binary_search', 'heap', 'math', 'bit', 'other')),
  status text not null default 'solved' check (status in ('attempted', 'solved', 'review')),
  day date not null,
  minutes integer check (minutes is null or minutes between 1 and 600),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index dsa_problems_user_idx on public.dsa_problems(user_id, day desc);
create trigger dsa_problems_day before insert or update of day on public.dsa_problems
  for each row execute function public.check_log_day();
create trigger dsa_problems_limit before insert on public.dsa_problems
  for each row execute function public.enforce_daily_row_limit(50);

create table public.placement_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('aptitude', 'technical', 'dsa', 'hr', 'resume', 'projects', 'mock', 'company', 'other')),
  title text not null check (char_length(title) between 1 and 120),
  due_date date,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, category, title) -- makes "add the suggested checklist" safe to click twice
);
create trigger placement_tasks_limit before insert on public.placement_tasks
  for each row execute function public.enforce_user_row_limit(200);

create table public.job_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company text not null check (char_length(company) between 1 and 80),
  role text not null check (char_length(role) between 1 and 80),
  status text not null default 'wishlist' check (status in ('wishlist', 'applied', 'oa', 'interview', 'offer', 'rejected', 'withdrawn')),
  applied_on date,
  next_step_on date,
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index job_applications_user_idx on public.job_applications(user_id, updated_at desc);
create trigger job_applications_touch before update on public.job_applications
  for each row execute function public.touch_updated_at();
create trigger job_applications_limit before insert on public.job_applications
  for each row execute function public.enforce_user_row_limit(300);

-- ================================================================ LIFESTYLE
create table public.sleep_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, -- the date you woke up, in your timezone (computed by log_sleep)
  slept_at timestamptz not null,
  woke_at timestamptz not null,
  quality smallint check (quality is null or quality between 1 and 5),
  duration_min integer generated always as ((extract(epoch from (woke_at - slept_at)) / 60)::integer) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day),
  check (woke_at - slept_at between interval '15 minutes' and interval '20 hours')
);
create trigger sleep_logs_day before insert or update of day on public.sleep_logs
  for each row execute function public.check_log_day();
create trigger sleep_logs_touch before update on public.sleep_logs
  for each row execute function public.touch_updated_at();

create table public.water_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  ml integer not null check (ml between 10 and 5000),
  created_at timestamptz not null default now()
);
create index water_logs_user_day_idx on public.water_logs(user_id, day);
create trigger water_logs_day before insert or update of day on public.water_logs
  for each row execute function public.check_log_day();
create trigger water_logs_limit before insert on public.water_logs
  for each row execute function public.enforce_daily_row_limit(100);

create table public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  period text not null default 'custom' check (period in ('morning', 'evening', 'custom')),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, user_id)
);
create trigger routines_limit before insert on public.routines
  for each row execute function public.enforce_user_row_limit(10, 'archived_at is null');

create table public.routine_steps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  routine_id uuid not null,
  title text not null check (char_length(title) between 1 and 80),
  position smallint not null default 0 check (position between 0 and 100),
  created_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (routine_id, user_id) references public.routines(id, user_id) on delete cascade
);
create index routine_steps_routine_idx on public.routine_steps(routine_id, position);

create or replace function public.enforce_steps_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.routine_steps where routine_id = new.routine_id) >= 20 then
    raise exception 'a routine can have at most 20 steps' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger routine_steps_limit before insert on public.routine_steps
  for each row execute function public.enforce_steps_limit();

create table public.routine_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  step_id uuid not null,
  day date not null,
  created_at timestamptz not null default now(),
  unique (step_id, day),
  foreign key (step_id, user_id) references public.routine_steps(id, user_id) on delete cascade
);
create index routine_checks_user_day_idx on public.routine_checks(user_id, day);
create trigger routine_checks_day before insert or update of day on public.routine_checks
  for each row execute function public.check_log_day();
create trigger routine_checks_limit before insert on public.routine_checks
  for each row execute function public.enforce_daily_row_limit(200);

-- ================================================================ MIND (private)
create table public.mood_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  mood smallint not null check (mood between 1 and 5),
  energy smallint check (energy is null or energy between 1 and 5),
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now()
);
create index mood_logs_user_day_idx on public.mood_logs(user_id, day desc);
create trigger mood_logs_day before insert or update of day on public.mood_logs
  for each row execute function public.check_log_day();
create trigger mood_logs_limit before insert on public.mood_logs
  for each row execute function public.enforce_daily_row_limit(10);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  title text check (title is null or char_length(title) <= 100),
  body text not null check (char_length(body) between 1 and 10000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journal_entries_user_idx on public.journal_entries(user_id, day desc, created_at desc);
create trigger journal_entries_day before insert or update of day on public.journal_entries
  for each row execute function public.check_log_day();
create trigger journal_entries_touch before update on public.journal_entries
  for each row execute function public.touch_updated_at();
create trigger journal_entries_limit before insert on public.journal_entries
  for each row execute function public.enforce_daily_row_limit(20);

-- ================================================================ SELF-CARE
create table public.care_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('skincare', 'haircare', 'grooming')),
  title text not null check (char_length(title) between 1 and 80),
  every_days smallint not null default 1 check (every_days between 1 and 90),
  time_of_day text not null default 'any' check (time_of_day in ('am', 'pm', 'any')),
  notes text check (notes is null or char_length(notes) <= 200),
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (id, user_id)
);
create trigger care_items_limit before insert on public.care_items
  for each row execute function public.enforce_user_row_limit(40, 'archived_at is null');

create table public.care_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null,
  day date not null,
  created_at timestamptz not null default now(),
  unique (item_id, day),
  foreign key (item_id, user_id) references public.care_items(id, user_id) on delete cascade
);
create index care_logs_user_day_idx on public.care_logs(user_id, day);
create trigger care_logs_day before insert or update of day on public.care_logs
  for each row execute function public.check_log_day();
create trigger care_logs_limit before insert on public.care_logs
  for each row execute function public.enforce_daily_row_limit(60);

-- ================================================================ RLS + privileges
do $$
declare t text;
begin
  foreach t in array array['subjects', 'study_tasks', 'focus_sessions', 'dsa_problems', 'placement_tasks', 'job_applications',
    'sleep_logs', 'water_logs', 'routines', 'routine_steps', 'routine_checks', 'mood_logs', 'journal_entries', 'care_items', 'care_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t || ' select own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t || ' insert own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t || ' update own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t || ' delete own', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- focus_sessions and sleep_logs are RPC-only for writes (no insert/update privilege); the rest are client-written
-- with column grants. Deleting a focus session removes the XP it earned (cascade), so it is allowed.
grant delete on public.focus_sessions, public.sleep_logs to authenticated;

grant insert (user_id, name) on public.subjects to authenticated;
grant update (name, archived_at) on public.subjects to authenticated;

grant delete on public.study_tasks to authenticated;
grant insert (user_id, subject_id, title, due_date, est_minutes) on public.study_tasks to authenticated;
grant update (subject_id, title, due_date, est_minutes, done_at) on public.study_tasks to authenticated;

grant delete on public.dsa_problems to authenticated;
grant insert (user_id, title, platform, url, difficulty, topic, status, day, minutes, notes) on public.dsa_problems to authenticated;
grant update (title, platform, url, difficulty, topic, status, day, minutes, notes) on public.dsa_problems to authenticated;

grant delete on public.placement_tasks to authenticated;
grant insert (user_id, category, title, due_date) on public.placement_tasks to authenticated;
grant update (category, title, due_date, done_at) on public.placement_tasks to authenticated;

grant delete on public.job_applications to authenticated;
grant insert (user_id, company, role, status, applied_on, next_step_on, notes) on public.job_applications to authenticated;
grant update (company, role, status, applied_on, next_step_on, notes) on public.job_applications to authenticated;

grant delete on public.water_logs to authenticated;
grant insert (user_id, day, ml) on public.water_logs to authenticated;

grant delete on public.routines to authenticated;
grant insert (user_id, name, period) on public.routines to authenticated;
grant update (name, period, archived_at) on public.routines to authenticated;

grant delete on public.routine_steps to authenticated;
grant insert (user_id, routine_id, title, position) on public.routine_steps to authenticated;
grant update (title, position) on public.routine_steps to authenticated;

grant delete on public.routine_checks to authenticated;
grant insert (user_id, step_id, day) on public.routine_checks to authenticated;

grant delete on public.mood_logs to authenticated;
grant insert (user_id, day, mood, energy, note) on public.mood_logs to authenticated;
grant update (mood, energy, note) on public.mood_logs to authenticated;

grant delete on public.journal_entries to authenticated;
grant insert (user_id, day, title, body) on public.journal_entries to authenticated;
grant update (title, body) on public.journal_entries to authenticated;

grant delete on public.care_items to authenticated;
grant insert (user_id, category, title, every_days, time_of_day, notes) on public.care_items to authenticated;
grant update (category, title, every_days, time_of_day, notes, archived_at) on public.care_items to authenticated;

grant delete on public.care_logs to authenticated;
grant insert (user_id, item_id, day) on public.care_logs to authenticated;

-- ================================================================ study XP (replaces award_xp: one more source link)
insert into public.xp_rules (source, amount, daily_cap) values ('study', 10, 100);
alter table public.xp_events add column focus_session_id uuid unique references public.focus_sessions(id) on delete cascade;

drop function public.award_xp(uuid, text, uuid, uuid, uuid);
create or replace function public.award_xp(
  p_user uuid, p_source text,
  p_habit_completion_id uuid default null, p_goal_id uuid default null, p_workout_id uuid default null,
  p_focus_session_id uuid default null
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

  insert into public.xp_events (user_id, amount, source, habit_completion_id, goal_id, workout_id, focus_session_id)
  values (p_user, r.amount, p_source, p_habit_completion_id, p_goal_id, p_workout_id, p_focus_session_id)
  on conflict do nothing
  returning id into ins;

  return case when ins is null then 0 else r.amount end;
end $$;
revoke all on function public.award_xp(uuid, text, uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- ================================================================ focus session RPCs (server clock)
-- Honest limit: "started, then waited" earns XP even if nobody studied. Like BODY LEVEL, this is friction and
-- consistency, not proof. What it does guarantee: the time actually elapsed on the server.
create or replace function public.start_focus_session(
  p_planned_minutes integer, p_subject_id uuid default null, p_task_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  sid uuid;
  st timestamptz;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_planned_minutes is null or p_planned_minutes < 5 or p_planned_minutes > 120 then
    raise exception 'planned minutes must be between 5 and 120' using errcode = '22023';
  end if;

  -- A forgotten session must not block you forever: sessions older than planned time + 10 minutes are ended.
  update public.focus_sessions
  set abandoned_at = now()
  where user_id = uid and completed_at is null and abandoned_at is null
    and started_at < now() - (planned_minutes * interval '1 minute') - interval '10 minutes';

  if exists (select 1 from public.focus_sessions where user_id = uid and completed_at is null and abandoned_at is null) then
    raise exception 'You already have a focus session in progress' using errcode = '55000';
  end if;

  -- Subject/task ownership is enforced by the composite foreign keys.
  insert into public.focus_sessions (user_id, subject_id, task_id, planned_minutes)
  values (uid, p_subject_id, p_task_id, p_planned_minutes)
  returning id, started_at into sid, st;
  return jsonb_build_object('id', sid, 'started_at', st, 'planned_minutes', p_planned_minutes);
end $$;

create or replace function public.complete_focus_session(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  s public.focus_sessions;
  elapsed numeric;
  is_late boolean;
  awarded integer := 0;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into s from public.focus_sessions where id = p_id and user_id = uid for update;
  if not found then raise exception 'session not found' using errcode = 'P0002'; end if;

  if s.completed_at is not null then
    return jsonb_build_object('already_completed', true, 'xp_awarded', 0, 'credited_minutes', s.credited_minutes, 'late', false);
  end if;
  if s.abandoned_at is not null then raise exception 'this session was abandoned' using errcode = '55000'; end if;

  elapsed := extract(epoch from (now() - s.started_at));
  if elapsed < s.planned_minutes * 60 * 0.95 then
    raise exception 'too early: % more seconds to go', ceil(s.planned_minutes * 60 * 0.95 - elapsed) using errcode = '55000';
  end if;
  is_late := elapsed > s.planned_minutes * 60 + 600;

  update public.focus_sessions set completed_at = now(), credited_minutes = s.planned_minutes where id = s.id;
  -- Flat XP per session of 15+ minutes; late completions are recorded but earn nothing.
  if not is_late and s.planned_minutes >= 15 then
    awarded := public.award_xp(uid, 'study', null, null, null, s.id);
  end if;
  return jsonb_build_object('already_completed', false, 'xp_awarded', awarded, 'credited_minutes', s.planned_minutes, 'late', is_late);
end $$;

create or replace function public.abandon_focus_session(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.focus_sessions where id = p_id and user_id = uid) then
    raise exception 'session not found' using errcode = 'P0002';
  end if;
  update public.focus_sessions set abandoned_at = now()
  where id = p_id and user_id = uid and completed_at is null and abandoned_at is null;
end $$;

-- ================================================================ sleep RPC (self-reported times, bounded, no XP)
create or replace function public.log_sleep(p_slept_at timestamptz, p_woke_at timestamptz, p_quality integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  tz text;
  d date;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_slept_at is null or p_woke_at is null or p_woke_at <= p_slept_at then
    raise exception 'wake-up time must be after bedtime' using errcode = '22023';
  end if;
  if p_woke_at - p_slept_at < interval '15 minutes' or p_woke_at - p_slept_at > interval '20 hours' then
    raise exception 'sleep must be between 15 minutes and 20 hours' using errcode = '22023';
  end if;
  if p_woke_at > now() + interval '10 minutes' then
    raise exception 'wake-up time cannot be in the future' using errcode = '22008';
  end if;
  if p_woke_at < now() - interval '30 days' then
    raise exception 'sleep can only be logged for the last 30 days' using errcode = '22008';
  end if;
  if p_quality is not null and p_quality not between 1 and 5 then
    raise exception 'quality must be 1 to 5' using errcode = '22023';
  end if;

  tz := coalesce((select timezone from public.profiles where id = uid), 'UTC');
  d := (p_woke_at at time zone tz)::date;
  insert into public.sleep_logs (user_id, day, slept_at, woke_at, quality) values (uid, d, p_slept_at, p_woke_at, p_quality)
  on conflict (user_id, day) do update set slept_at = excluded.slept_at, woke_at = excluded.woke_at, quality = excluded.quality;
end $$;

-- ================================================================ aggregates (never client sums over capped selects)
create or replace function public.focus_minutes_by_day(p_days integer default 14) returns table (day date, minutes bigint)
language sql stable security definer set search_path = '' as $$
  select (s.completed_at at time zone coalesce((select timezone from public.profiles where id = auth.uid()), 'UTC'))::date as day,
         sum(s.credited_minutes)::bigint as minutes
  from public.focus_sessions s
  where s.user_id = auth.uid() and s.completed_at is not null
    and s.completed_at > now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 90) + 1)
  group by 1 order by 1
$$;

create or replace function public.water_by_day(p_days integer default 7) returns table (day date, ml bigint)
language sql stable security invoker set search_path = '' as $$
  select w.day, sum(w.ml)::bigint
  from public.water_logs w
  where w.user_id = (select auth.uid()) and w.day > current_date - least(greatest(coalesce(p_days, 7), 1), 90) - 1
  group by w.day order by w.day
$$;

create or replace function public.mood_by_day(p_days integer default 14) returns table (day date, avg_mood numeric, n bigint)
language sql stable security invoker set search_path = '' as $$
  select m.day, round(avg(m.mood), 2), count(*)::bigint
  from public.mood_logs m
  where m.user_id = (select auth.uid()) and m.day > current_date - least(greatest(coalesce(p_days, 14), 1), 365) - 1
  group by m.day order by m.day
$$;

create or replace function public.dsa_summary() returns table (topic text, difficulty text, status text, n bigint)
language sql stable security invoker set search_path = '' as $$
  select p.topic, p.difficulty, p.status, count(*)::bigint
  from public.dsa_problems p
  where p.user_id = (select auth.uid())
  group by p.topic, p.difficulty, p.status
$$;

create or replace function public.care_last_done() returns table (item_id uuid, last_day date)
language sql stable security invoker set search_path = '' as $$
  select l.item_id, max(l.day)
  from public.care_logs l
  where l.user_id = (select auth.uid())
  group by l.item_id
$$;

-- ================================================================ function privileges
revoke all on function public.enforce_user_row_limit() from public, anon, authenticated;
revoke all on function public.enforce_steps_limit() from public, anon, authenticated;

revoke all on function public.start_focus_session(integer, uuid, uuid) from public, anon;
revoke all on function public.complete_focus_session(uuid) from public, anon;
revoke all on function public.abandon_focus_session(uuid) from public, anon;
revoke all on function public.log_sleep(timestamptz, timestamptz, integer) from public, anon;
revoke all on function public.focus_minutes_by_day(integer) from public, anon;
revoke all on function public.water_by_day(integer) from public, anon;
revoke all on function public.mood_by_day(integer) from public, anon;
revoke all on function public.dsa_summary() from public, anon;
revoke all on function public.care_last_done() from public, anon;
grant execute on function public.start_focus_session(integer, uuid, uuid) to authenticated;
grant execute on function public.complete_focus_session(uuid) to authenticated;
grant execute on function public.abandon_focus_session(uuid) to authenticated;
grant execute on function public.log_sleep(timestamptz, timestamptz, integer) to authenticated;
grant execute on function public.focus_minutes_by_day(integer) to authenticated;
grant execute on function public.water_by_day(integer) to authenticated;
grant execute on function public.mood_by_day(integer) to authenticated;
grant execute on function public.dsa_summary() to authenticated;
grant execute on function public.care_last_done() to authenticated;
