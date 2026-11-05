-- LEVEL UP: Phase 2. Habits, goals and server-side LIFE LEVEL XP awards.
-- Run after 0001 and 0002. Clients never write XP: they call the RPCs below, which re-check ownership,
-- compute "today" server-side in the user's timezone and enforce per-day XP caps.

-- ---------------------------------------------------------------- timezone
alter table public.profiles add column if not exists timezone text not null default 'UTC';
alter table public.profiles add column if not exists timezone_set_at timestamptz;

-- "Today" (habit day uniqueness) is derived from this zone, so it must not be hoppable: after the first
-- change, the zone can change at most once per 24h. Residual effect is bounded: local dates stay within about
-- a day of UTC's, so total completions over N real days can exceed N by at most 2. XP is capped separately
-- by a rolling 24h window (see award_xp) that does not depend on the timezone at all.
create or replace function public.set_timezone(p_tz text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cur text;
  last_set timestamptz;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_tz) then
    raise exception 'unknown timezone: %', p_tz using errcode = '22023';
  end if;

  select timezone, timezone_set_at into cur, last_set from public.profiles where id = uid for update;
  if not found then raise exception 'profile not found' using errcode = 'P0002'; end if;
  if cur = p_tz then return; end if;
  if last_set is not null and last_set > now() - interval '24 hours' then
    raise exception 'timezone can only be changed once every 24 hours' using errcode = '55000';
  end if;

  update public.profiles set timezone = p_tz, timezone_set_at = now() where id = uid;
end $$;

-- Internal helper: the user's current local date. Never trusts a client-supplied day.
create or replace function public.user_today(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select timezone from public.profiles where id = p_user), 'UTC'))::date
$$;

-- ---------------------------------------------------------------- XP rules (single source of truth)
create table public.xp_rules (
  source text primary key,
  amount integer not null check (amount > 0),
  daily_cap integer not null check (daily_cap >= amount)
);
insert into public.xp_rules (source, amount, daily_cap) values ('habit', 10, 200), ('goal', 50, 100);

alter table public.xp_rules enable row level security;
create policy "xp_rules read" on public.xp_rules for select to authenticated using (true);
revoke all on public.xp_rules from anon, authenticated;
grant select on public.xp_rules to authenticated;

-- ---------------------------------------------------------------- habits
create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create index habits_user_idx on public.habits(user_id);

create table public.habit_completions (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (habit_id, day)
);
create index habit_completions_user_day_idx on public.habit_completions(user_id, day);

alter table public.habits enable row level security;
alter table public.habit_completions enable row level security;

create policy "habits select own" on public.habits for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "habits insert own" on public.habits for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "habits update own" on public.habits for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "completions select own" on public.habit_completions for select to authenticated
  using ((select auth.uid()) = user_id);

-- Habits are archived, never deleted (deleting would cascade away earned XP). Completions are RPC-only.
revoke all on public.habits, public.habit_completions from anon, authenticated;
grant select on public.habits to authenticated;
grant insert (user_id, title) on public.habits to authenticated;
grant update (title, archived_at) on public.habits to authenticated;
grant select on public.habit_completions to authenticated;

create or replace function public.enforce_active_habit_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.archived_at is null and (
    select count(*) from public.habits
    where user_id = new.user_id and archived_at is null and id <> new.id
  ) >= 20 then
    raise exception 'Active habit limit (20) reached' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger habits_active_cap before insert or update of archived_at on public.habits
  for each row execute function public.enforce_active_habit_cap();

-- ---------------------------------------------------------------- goals: completion only via RPC
create or replace function public.enforce_active_goal_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.goals where user_id = new.user_id and completed_at is null) >= 50 then
    raise exception 'Active goal limit (50) reached' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger goals_active_cap before insert on public.goals
  for each row execute function public.enforce_active_goal_cap();

revoke insert, update on public.goals from authenticated;
grant insert (user_id, title, target_date) on public.goals to authenticated;
grant update (title, target_date) on public.goals to authenticated;

-- ---------------------------------------------------------------- XP ledger links (idempotent awards)
-- Un-completing a habit removes its XP (cascade). Deleting a completed goal keeps the XP it earned.
alter table public.xp_events
  add column habit_completion_id uuid unique references public.habit_completions(id) on delete cascade,
  add column goal_id uuid unique references public.goals(id) on delete set null;

-- Internal: the ONLY writer of xp_events. Not callable by API roles. `daily_cap` is per rolling 24 hours.
create or replace function public.award_xp(
  p_user uuid, p_source text, p_habit_completion_id uuid default null, p_goal_id uuid default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r public.xp_rules;
  earned integer;
  ins uuid;
begin
  select * into r from public.xp_rules where source = p_source;
  if not found then raise exception 'unknown xp source: %', p_source; end if;

  -- Serialize cap checks per user+source so concurrent calls cannot both slip under the cap.
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_source, 0));

  -- Rolling 24h window, deliberately NOT a calendar day: it has no timezone input, so changing
  -- zones cannot move a boundary and reset the cap.
  select coalesce(sum(amount), 0) into earned from public.xp_events
  where user_id = p_user and source = p_source and created_at > now() - interval '24 hours';
  if earned + r.amount > r.daily_cap then return 0; end if;

  insert into public.xp_events (user_id, amount, source, habit_completion_id, goal_id)
  values (p_user, r.amount, p_source, p_habit_completion_id, p_goal_id)
  on conflict do nothing
  returning id into ins;

  return case when ins is null then 0 else r.amount end;
end $$;

-- ---------------------------------------------------------------- client RPCs
-- security definer bypasses RLS, so every function checks ownership explicitly.
create or replace function public.complete_habit(p_habit_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  h public.habits;
  today date;
  cid uuid;
  awarded integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into h from public.habits where id = p_habit_id and user_id = uid;
  if not found then raise exception 'habit not found' using errcode = 'P0002'; end if;
  if h.archived_at is not null then raise exception 'habit is archived' using errcode = '22023'; end if;

  today := public.user_today(uid);
  insert into public.habit_completions (habit_id, user_id, day) values (p_habit_id, uid, today)
  on conflict (habit_id, day) do nothing
  returning id into cid;

  if cid is null then
    return jsonb_build_object('already_completed', true, 'xp_awarded', 0, 'day', today);
  end if;
  awarded := public.award_xp(uid, 'habit', cid, null);
  return jsonb_build_object('already_completed', false, 'xp_awarded', awarded, 'day', today);
end $$;

-- Today only: past days are immutable so streaks and history cannot be rewritten.
create or replace function public.uncomplete_habit(p_habit_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  removed uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if not exists (select 1 from public.habits where id = p_habit_id and user_id = uid) then
    raise exception 'habit not found' using errcode = 'P0002';
  end if;
  delete from public.habit_completions
  where habit_id = p_habit_id and user_id = uid and day = public.user_today(uid)
  returning id into removed;
  return jsonb_build_object('uncompleted', removed is not null);
end $$;

create or replace function public.complete_goal(p_goal_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  gid uuid;
  awarded integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  update public.goals set completed_at = now()
  where id = p_goal_id and user_id = uid and completed_at is null
  returning id into gid;

  if gid is null then
    if exists (select 1 from public.goals where id = p_goal_id and user_id = uid) then
      return jsonb_build_object('already_completed', true, 'xp_awarded', 0);
    end if;
    raise exception 'goal not found' using errcode = 'P0002';
  end if;
  awarded := public.award_xp(uid, 'goal', null, gid);
  return jsonb_build_object('already_completed', false, 'xp_awarded', awarded);
end $$;

-- Server-side total: a client-side sum is silently truncated by PostgREST's 1000-row limit.
create or replace function public.get_total_xp() returns bigint
language sql stable security invoker set search_path = '' as $$
  select coalesce(sum(amount), 0)::bigint from public.xp_events where user_id = (select auth.uid())
$$;

-- ---------------------------------------------------------------- function privileges
-- New functions are executable by PUBLIC by default; lock everything down explicitly.
revoke all on function public.award_xp(uuid, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.user_today(uuid) from public, anon, authenticated;
revoke all on function public.enforce_active_habit_cap() from public, anon, authenticated;
revoke all on function public.enforce_active_goal_cap() from public, anon, authenticated;

revoke all on function public.set_timezone(text) from public, anon;
revoke all on function public.complete_habit(uuid) from public, anon;
revoke all on function public.uncomplete_habit(uuid) from public, anon;
revoke all on function public.complete_goal(uuid) from public, anon;
revoke all on function public.get_total_xp() from public, anon;
grant execute on function public.set_timezone(text) to authenticated;
grant execute on function public.complete_habit(uuid) to authenticated;
grant execute on function public.uncomplete_habit(uuid) to authenticated;
grant execute on function public.complete_goal(uuid) to authenticated;
grant execute on function public.get_total_xp() to authenticated;
