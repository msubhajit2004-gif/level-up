-- LEVEL UP: Phase 6. Steps from Health Connect (Android), plus a manual fallback.
-- Run after 0001-0006.
--
-- Steps earn NO XP and are NOT used by challenges, so a client-reported number has nothing to farm. The `source` label
-- is reported by the device: it tells the UI which entry to show and who may overwrite it, it is not a trust signal.
-- Rules: measured (Health Connect) data replaces manual data for the same day; manual entry can never overwrite a
-- Health Connect day; days with no Health Connect data are never written, so manual entry for them keeps working.

alter table public.daily_steps add column if not exists updated_at timestamptz not null default now();
create trigger daily_steps_touch before update on public.daily_steps
  for each row execute function public.touch_updated_at();

alter table public.profiles add column if not exists health_synced_at timestamptz;

-- Writes go through the functions below, so clients lose direct insert/update/delete.
revoke insert, update, delete on public.daily_steps from authenticated;
grant select on public.daily_steps to authenticated;

create or replace function public.log_steps_manual(p_day date, p_steps integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  today := public.user_today(uid);
  if p_day is null or p_day > today or p_day < today - 6 then
    raise exception 'Steps can only be logged for today and the previous 6 days' using errcode = '22008';
  end if;
  if exists (select 1 from public.daily_steps where user_id = uid and day = p_day and source = 'health_connect') then
    raise exception 'Steps for that day are synced from Health Connect and cannot be edited' using errcode = '55000';
  end if;
  -- The table CHECK constraints (0 to 200000) reject anything else.
  insert into public.daily_steps (user_id, day, steps, source) values (uid, p_day, p_steps, 'manual')
  on conflict (user_id, day) do update set steps = excluded.steps
  where public.daily_steps.source = 'manual';
end $$;

create or replace function public.sync_health_steps(p_days date[], p_steps integer[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date;
  n integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_days is null or p_steps is null or cardinality(p_days) <> cardinality(p_steps) then
    raise exception 'days and steps must be lists of the same length' using errcode = '22023';
  end if;
  n := cardinality(p_days);
  if n = 0 then return 0; end if;
  if n > 31 then raise exception 'at most 31 days can be synced at once' using errcode = '22023'; end if;
  today := public.user_today(uid);
  if exists (select 1 from unnest(p_days) as d where d is null or d > today or d < today - 30) then
    raise exception 'days must be within the last 30 days (up to today)' using errcode = '22008';
  end if;
  if exists (select 1 from unnest(p_steps) as s where s is null or s < 0 or s > 200000) then
    raise exception 'steps must be between 0 and 200000' using errcode = '22003';
  end if;
  if (select count(*) <> count(distinct d) from unnest(p_days) as d) then
    raise exception 'each day may appear only once in a sync' using errcode = '22023';
  end if;

  insert into public.daily_steps (user_id, day, steps, source)
  select uid, t.d, t.s, 'health_connect' from unnest(p_days, p_steps) as t(d, s)
  on conflict (user_id, day) do update set steps = excluded.steps, source = 'health_connect';

  update public.profiles set health_synced_at = now() where id = uid;
  return n;
end $$;

revoke all on function public.log_steps_manual(date, integer) from public, anon;
revoke all on function public.sync_health_steps(date[], integer[]) from public, anon;
grant execute on function public.log_steps_manual(date, integer) to authenticated;
grant execute on function public.sync_health_steps(date[], integer[]) to authenticated;
