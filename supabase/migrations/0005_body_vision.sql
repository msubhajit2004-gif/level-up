-- LEVEL UP: Phase 4. BODY VISION (body photos, goals, verified milestones) and BODY LEVEL.
-- Run after 0001-0004.
--
-- BODY LEVEL is independent of LIFE LEVEL: it is derived only from weight_logs, body_photos and body_goals and
-- never touches xp_events. It is a per-goal ratchet: unlocked milestones are written only by a trigger and are never
-- revoked; a new goal starts again at level 1.
--
-- "Verified" means attestation plus consistency, NOT proof (no AI looks at photos). The server owns time, so
-- back-dated entries can never count. A weigh-in W is verified when ALL of these hold:
--   1. contemporaneous: W.day is within 1 day of the date W was actually recorded (updated_at, user's timezone);
--   2. recorded after the active goal was created;
--   3. a body photo exists for W.day that was uploaded within 36h of W being recorded;
--   4. a later contemporaneous weigh-in was RECORDED at least 3 days after W and is not worse than W by more than 0.5 kg
--      in the goal's direction (one-sided: continuing to lose is fine).
-- Editing a weigh-in restarts its clock (updated_at moves). All tunables live in body_rules.

-- ---------------------------------------------------------------- rules (single source of truth, select-only)
create table public.body_rules (
  id boolean primary key default true check (id),
  confirm_days integer not null default 3 check (confirm_days >= 1),
  tolerance_kg numeric(3, 1) not null default 0.5 check (tolerance_kg >= 0),
  photo_window_hours integer not null default 36 check (photo_window_hours >= 1),
  min_step_kg numeric(3, 1) not null default 0.5,
  max_step_kg numeric(3, 1) not null default 5,
  default_step_kg numeric(3, 1) not null default 1,
  max_milestones integer not null default 200,
  min_daily_change_kg numeric(3, 1) not null default 1.5,
  max_daily_change_pct numeric(4, 1) not null default 2.5,
  max_total_change_pct numeric(4, 1) not null default 30,
  min_weigh_ins_for_projection integer not null default 4,
  min_projection_span_days integer not null default 14
);
insert into public.body_rules default values;
alter table public.body_rules enable row level security;
create policy "body_rules read" on public.body_rules for select to authenticated using (true);
revoke all on public.body_rules from anon, authenticated;
grant select on public.body_rules to authenticated;

-- ---------------------------------------------------------------- profile inputs for the calculator and guardrails
alter table public.profiles
  add column if not exists height_cm numeric(4, 1) check (height_cm is null or height_cm between 100 and 250),
  add column if not exists sex text check (sex is null or sex in ('female', 'male')),
  add column if not exists birth_year integer check (birth_year is null or birth_year between 1900 and 2100),
  add column if not exists activity_level text
    check (activity_level is null or activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active'));
grant update (height_cm, sex, birth_year, activity_level) on public.profiles to authenticated;

-- ---------------------------------------------------------------- weight plausibility (replaces log_weight from 0004)
-- Catches typos (8.0 for 80.0) by comparing with the nearest earlier AND later weigh-in; it is not policing.
-- Also: re-saving an unchanged weight does not touch the row, so it cannot reset a confirmation clock.
create or replace function public.log_weight(p_day date, p_weight_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.body_rules;
  nb record;
  allowed numeric;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into r from public.body_rules;

  for nb in
    (select l.day, l.weight_kg from public.weight_logs l where l.user_id = uid and l.day < p_day order by l.day desc limit 1)
    union all
    (select l.day, l.weight_kg from public.weight_logs l where l.user_id = uid and l.day > p_day order by l.day asc limit 1)
  loop
    allowed := least(
      nb.weight_kg * r.max_total_change_pct / 100,
      greatest(r.min_daily_change_kg, nb.weight_kg * r.max_daily_change_pct / 100) * greatest(1, abs(p_day - nb.day))
    );
    if abs(p_weight_kg - nb.weight_kg) > allowed then
      raise exception 'That is % kg from your weigh-in of % kg on %. Please check the number',
        round(abs(p_weight_kg - nb.weight_kg), 1), nb.weight_kg, nb.day using errcode = '23514';
    end if;
  end loop;

  insert into public.weight_logs (user_id, day, weight_kg) values (uid, p_day, p_weight_kg)
  on conflict (user_id, day) do update set weight_kg = excluded.weight_kg
  where public.weight_logs.weight_kg is distinct from excluded.weight_kg;
end $$;

-- ---------------------------------------------------------------- body photos (private gallery)
create table public.body_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  pose text not null check (pose in ('front', 'side', 'back')),
  storage_path text not null unique,
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  constraint body_photos_path_own_folder check (storage_path ~ ('^' || user_id::text || '/body/[A-Za-z0-9._-]+$'))
);
create index body_photos_user_day_idx on public.body_photos(user_id, day desc);
create trigger body_photos_day before insert or update of day on public.body_photos
  for each row execute function public.check_log_day();
create trigger body_photos_limit before insert on public.body_photos
  for each row execute function public.enforce_daily_row_limit(12);

alter table public.body_photos enable row level security;
create policy "body photos select own" on public.body_photos for select to authenticated using ((select auth.uid()) = user_id);
create policy "body photos insert own" on public.body_photos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "body photos update own" on public.body_photos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "body photos delete own" on public.body_photos for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.body_photos from anon, authenticated;
grant select, delete on public.body_photos to authenticated;
grant insert (user_id, day, pose, storage_path, note) on public.body_photos to authenticated;
grant update (note) on public.body_photos to authenticated;

-- ---------------------------------------------------------------- goals + milestones (server-written only)
create table public.body_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  start_weight_kg numeric(5, 2) not null check (start_weight_kg between 20 and 500),
  target_weight_kg numeric(5, 2) not null check (target_weight_kg between 40 and 300),
  step_kg numeric(3, 1) not null check (step_kg between 0.5 and 5),
  start_day date not null,
  direction text generated always as (case when target_weight_kg < start_weight_kg then 'loss' else 'gain' end) stored,
  created_at timestamptz not null default now(),
  archived_at timestamptz,
  final_level integer,
  check (target_weight_kg <> start_weight_kg)
);
create unique index body_goals_one_active on public.body_goals(user_id) where archived_at is null;

create table public.body_milestones (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.body_goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  k integer not null check (k >= 1),
  weight_kg numeric(6, 2) not null,
  unlocked_at timestamptz not null default now(),
  evidence_weight_log_id uuid references public.weight_logs(id) on delete set null,
  unique (goal_id, k)
);

alter table public.body_goals enable row level security;
alter table public.body_milestones enable row level security;
create policy "body goals select own" on public.body_goals for select to authenticated using ((select auth.uid()) = user_id);
create policy "body milestones select own" on public.body_milestones for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.body_goals, public.body_milestones from anon, authenticated;
grant select on public.body_goals, public.body_milestones to authenticated;

-- ---------------------------------------------------------------- verification: ONE definition, used by the unlocker and the UI
create or replace function public.weighin_verification(p_user uuid)
returns table (
  weight_log_id uuid, day date, weight_kg numeric, recorded_at timestamptz,
  contemporaneous boolean, has_photo boolean, confirmed boolean, confirm_after timestamptz, status text
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  g public.body_goals;
  r public.body_rules;
  tz text;
begin
  select * into g from public.body_goals where user_id = p_user and archived_at is null;
  if not found then return; end if;
  select * into r from public.body_rules;
  tz := coalesce((select timezone from public.profiles where id = p_user), 'UTC');

  return query
  with w as (
    select l.id, l.day, l.weight_kg, l.updated_at,
           abs(l.day - (l.updated_at at time zone tz)::date) <= 1 as contemporaneous
    from public.weight_logs l
    where l.user_id = p_user and l.updated_at >= g.created_at
  ), x as (
    select w.*,
      exists (
        select 1 from public.body_photos p
        where p.user_id = p_user and p.day = w.day
          and abs(extract(epoch from (p.created_at - w.updated_at))) <= r.photo_window_hours * 3600
      ) as has_photo,
      exists (
        select 1 from w c
        where c.contemporaneous
          and c.updated_at >= w.updated_at + make_interval(days => r.confirm_days)
          and ((g.direction = 'loss' and c.weight_kg <= w.weight_kg + r.tolerance_kg)
            or (g.direction = 'gain' and c.weight_kg >= w.weight_kg - r.tolerance_kg))
      ) as confirmed
    from w
  )
  select x.id, x.day, x.weight_kg, x.updated_at, x.contemporaneous, x.has_photo, x.confirmed,
         x.updated_at + make_interval(days => r.confirm_days),
         case when not x.contemporaneous then 'backdated'
              when not x.has_photo then 'needs_photo'
              when not x.confirmed then 'awaiting_confirmation'
              else 'verified' end
  from x
  order by x.day desc
  limit 400;
end $$;

-- Client-facing view of the same function (the user only ever sees their own rows).
create or replace function public.get_weighin_status()
returns table (
  weight_log_id uuid, day date, weight_kg numeric, recorded_at timestamptz,
  contemporaneous boolean, has_photo boolean, confirmed boolean, confirm_after timestamptz, status text
)
language sql stable security definer set search_path = '' as $$
  select * from public.weighin_verification(auth.uid())
$$;

-- Unlocks every milestone the best verified weigh-in reaches. Idempotent; never deletes (the ratchet).
create or replace function public.refresh_body_milestones(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.body_goals;
  best record;
  max_k integer;
  reached integer;
begin
  select * into g from public.body_goals where user_id = p_user and archived_at is null;
  if not found then return; end if;

  select v.weight_log_id, v.weight_kg into best
  from public.weighin_verification(p_user) v
  where v.status = 'verified'
  order by case when g.direction = 'loss' then v.weight_kg else -v.weight_kg end, v.day
  limit 1;
  if not found then return; end if;

  max_k := floor(abs(g.target_weight_kg - g.start_weight_kg) / g.step_kg)::integer;
  reached := floor(
    greatest(0, case when g.direction = 'loss' then g.start_weight_kg - best.weight_kg else best.weight_kg - g.start_weight_kg end)
    / g.step_kg
  )::integer;

  insert into public.body_milestones (goal_id, user_id, k, weight_kg, evidence_weight_log_id)
  select g.id, p_user, k,
         case when g.direction = 'loss' then g.start_weight_kg - k * g.step_kg else g.start_weight_kg + k * g.step_kg end,
         best.weight_log_id
  from generate_series(1, least(max_k, reached)) as k
  on conflict (goal_id, k) do nothing;
end $$;

create or replace function public.trg_refresh_body() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.refresh_body_milestones(new.user_id);
  return null;
end $$;
create trigger weight_logs_refresh_body after insert or update of weight_kg on public.weight_logs
  for each row execute function public.trg_refresh_body();
create trigger body_photos_refresh_body after insert on public.body_photos
  for each row execute function public.trg_refresh_body();

-- ---------------------------------------------------------------- goals (the START weight comes from the server)
create or replace function public.archive_active_body_goal(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  update public.body_goals g
  set archived_at = now(),
      final_level = 1 + (select count(*) from public.body_milestones m where m.goal_id = g.id)
  where g.user_id = p_user and g.archived_at is null
$$;

create or replace function public.set_body_goal(p_target_kg numeric, p_step_kg numeric default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  r public.body_rules;
  prof public.profiles;
  start_w record;
  step numeric;
  age integer;
  gid uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into r from public.body_rules;
  select * into prof from public.profiles where id = uid;
  step := coalesce(p_step_kg, r.default_step_kg);
  if step < r.min_step_kg or step > r.max_step_kg then
    raise exception 'milestone step must be between % and % kg', r.min_step_kg, r.max_step_kg using errcode = '22023';
  end if;

  -- Start = the user's most recent weigh-in that was recorded in the last 72h and is contemporaneous. Never client-supplied.
  select l.weight_kg, l.day into start_w
  from public.weight_logs l
  where l.user_id = uid
    and l.updated_at > now() - interval '72 hours'
    and abs(l.day - (l.updated_at at time zone prof.timezone)::date) <= 1
  order by l.updated_at desc limit 1;
  if not found then
    raise exception 'Log your weight today first: a goal starts from a weigh-in recorded in the last 3 days' using errcode = '55000';
  end if;

  if p_target_kg is null or abs(p_target_kg - start_w.weight_kg) < step then
    raise exception 'target must differ from your current weight by at least one step (% kg)', step using errcode = '22023';
  end if;
  if floor(abs(p_target_kg - start_w.weight_kg) / step) > r.max_milestones then
    raise exception 'too many milestones: choose a larger step or a nearer target' using errcode = '22023';
  end if;

  if p_target_kg < start_w.weight_kg then
    -- Weight-loss safety: adults only, with height known, and never below a BMI of 18.5.
    if prof.height_cm is null or prof.birth_year is null then
      raise exception 'Add your height and birth year (About you) before setting a weight-loss goal' using errcode = '55000';
    end if;
    age := extract(year from (now() at time zone prof.timezone))::integer - prof.birth_year;
    if age < 18 then
      raise exception 'Weight-loss goals are only available to adults' using errcode = '55000';
    end if;
    if p_target_kg / power(prof.height_cm / 100, 2) < 18.5 then
      raise exception 'That target would put your BMI below 18.5. Choose a higher target' using errcode = '22023';
    end if;
  end if;

  perform public.archive_active_body_goal(uid);
  insert into public.body_goals (user_id, start_weight_kg, target_weight_kg, step_kg, start_day)
  values (uid, start_w.weight_kg, p_target_kg, step, start_w.day)
  returning id into gid;
  return jsonb_build_object('goal_id', gid, 'start_weight_kg', start_w.weight_kg);
end $$;

create or replace function public.archive_body_goal() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  perform public.archive_active_body_goal(uid);
end $$;

-- ---------------------------------------------------------------- function privileges
revoke all on function public.weighin_verification(uuid) from public, anon, authenticated;
revoke all on function public.refresh_body_milestones(uuid) from public, anon, authenticated;
revoke all on function public.trg_refresh_body() from public, anon, authenticated;
revoke all on function public.archive_active_body_goal(uuid) from public, anon, authenticated;

revoke all on function public.log_weight(date, numeric) from public, anon;
revoke all on function public.get_weighin_status() from public, anon;
revoke all on function public.set_body_goal(numeric, numeric) from public, anon;
revoke all on function public.archive_body_goal() from public, anon;
grant execute on function public.log_weight(date, numeric) to authenticated;
grant execute on function public.get_weighin_status() to authenticated;
grant execute on function public.set_body_goal(numeric, numeric) to authenticated;
grant execute on function public.archive_body_goal() to authenticated;
