-- LEVEL UP: Phase 3. Fitness (weight, measurements, workouts) and nutrition (real food database, meal logs, meal photos).
-- Run after 0001-0003, then import the food data (supabase/seed/foods/*.sql).
-- Principles: nutrition numbers can only come from the foods table (a trigger snapshots them; clients cannot write them),
-- all "log" writes go through RPCs that bind rows to auth.uid(), and workout XP reuses the server-side award path.

-- ---------------------------------------------------------------- profile: calorie target
alter table public.profiles add column if not exists daily_calorie_goal integer
  check (daily_calorie_goal is null or daily_calorie_goal between 800 and 10000);
grant update (daily_calorie_goal) on public.profiles to authenticated;

-- ---------------------------------------------------------------- generic helpers
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- Rejects log dates far from "today" in the user's timezone. security definer because user_today is not
-- executable by API roles, and triggers run as the invoker.
create or replace function public.check_log_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t date := public.user_today(new.user_id);
begin
  if new.day > t + 1 or new.day < t - 365 then
    raise exception 'date is out of range' using errcode = '22008';
  end if;
  return new;
end $$;

-- Usage: execute function enforce_daily_row_limit(max_rows). Keeps per-day lists small enough to never be truncated.
create or replace function public.enforce_daily_row_limit() returns trigger
language plpgsql set search_path = '' as $$
declare n integer;
begin
  execute format('select count(*) from public.%I where user_id = $1 and day = $2', tg_table_name)
    into n using new.user_id, new.day;
  if n >= tg_argv[0]::integer then
    raise exception 'daily limit of % entries reached', tg_argv[0] using errcode = '23514';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- foods (real database entries only)
create table public.foods (
  fdc_id bigint primary key,
  description text not null check (char_length(description) between 1 and 300),
  category text,
  kcal_100g numeric(7, 2) not null check (kcal_100g between 0 and 950),
  protein_100g numeric(6, 2) not null check (protein_100g between 0 and 100),
  carbs_100g numeric(6, 2) not null check (carbs_100g between 0 and 100),
  fat_100g numeric(6, 2) not null check (fat_100g between 0 and 100),
  fiber_100g numeric(6, 2) check (fiber_100g is null or fiber_100g between 0 and 100),
  source text not null,
  search tsvector generated always as (to_tsvector('simple', description)) stored
);
create index foods_search_idx on public.foods using gin (search);

alter table public.foods enable row level security;
create policy "foods read" on public.foods for select to authenticated using (true);
revoke all on public.foods from anon, authenticated;
grant select on public.foods to authenticated;

-- Prefix search over sanitized words. Input is never interpolated into a tsquery: only [alnum] words survive.
create or replace function public.search_foods(p_query text, p_limit integer default 25)
returns table (
  fdc_id bigint, description text, category text,
  kcal_100g numeric, protein_100g numeric, carbs_100g numeric, fat_100g numeric, fiber_100g numeric
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  words text[];
  q pg_catalog.tsquery;
begin
  words := array(
    select w from unnest(regexp_split_to_array(lower(coalesce(p_query, '')), '[^[:alnum:]]+')) as w
    where w <> '' limit 8
  );
  if cardinality(words) = 0 then return; end if;
  q := to_tsquery('simple', (select string_agg(w || ':*', ' & ') from unnest(words) as w));
  return query
    select f.fdc_id, f.description, f.category, f.kcal_100g, f.protein_100g, f.carbs_100g, f.fat_100g, f.fiber_100g
    from public.foods f
    where f.search @@ q
    order by ts_rank(f.search, q) desc, char_length(f.description), f.fdc_id
    limit least(greatest(coalesce(p_limit, 25), 1), 50);
end $$;

-- ---------------------------------------------------------------- meal logs (nutrition snapshotted from foods)
create table public.meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  meal_type text not null check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  food_id bigint not null references public.foods(fdc_id),
  grams numeric(7, 1) not null check (grams > 0 and grams <= 5000),
  -- Filled by trigger from foods, never by clients. Snapshotted so past days do not change if foods are corrected.
  kcal numeric(8, 1) not null,
  protein_g numeric(8, 1) not null,
  carbs_g numeric(8, 1) not null,
  fat_g numeric(8, 1) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index meal_logs_user_day_idx on public.meal_logs(user_id, day);

create or replace function public.snapshot_meal_nutrition() returns trigger
language plpgsql set search_path = '' as $$
declare f public.foods;
begin
  select * into f from public.foods where fdc_id = new.food_id;
  if not found then raise exception 'unknown food' using errcode = '23503'; end if;
  new.kcal := round(f.kcal_100g * new.grams / 100, 1);
  new.protein_g := round(f.protein_100g * new.grams / 100, 1);
  new.carbs_g := round(f.carbs_100g * new.grams / 100, 1);
  new.fat_g := round(f.fat_100g * new.grams / 100, 1);
  new.updated_at := now();
  return new;
end $$;
create trigger meal_logs_snapshot before insert or update of grams, food_id on public.meal_logs
  for each row execute function public.snapshot_meal_nutrition();
create trigger meal_logs_day before insert or update of day on public.meal_logs
  for each row execute function public.check_log_day();
create trigger meal_logs_limit before insert on public.meal_logs
  for each row execute function public.enforce_daily_row_limit(100);

alter table public.meal_logs enable row level security;
create policy "meals select own" on public.meal_logs for select to authenticated using ((select auth.uid()) = user_id);
create policy "meals insert own" on public.meal_logs for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "meals update own" on public.meal_logs for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "meals delete own" on public.meal_logs for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.meal_logs from anon, authenticated;
grant select, delete on public.meal_logs to authenticated;
grant insert (user_id, day, meal_type, food_id, grams) on public.meal_logs to authenticated;
grant update (meal_type, grams) on public.meal_logs to authenticated;

-- ---------------------------------------------------------------- meal photos (stored, never analyzed)
create table public.meal_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  meal_type text check (meal_type is null or meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  storage_path text not null unique,
  caption text check (caption is null or char_length(caption) <= 200),
  created_at timestamptz not null default now(),
  -- Must live in the owner's own folder of the private bucket: {user_id}/meals/{file}
  constraint meal_photos_path_own_folder
    check (storage_path ~ ('^' || user_id::text || '/meals/[A-Za-z0-9._-]+$'))
);
create index meal_photos_user_day_idx on public.meal_photos(user_id, day);
create trigger meal_photos_day before insert or update of day on public.meal_photos
  for each row execute function public.check_log_day();
create trigger meal_photos_limit before insert on public.meal_photos
  for each row execute function public.enforce_daily_row_limit(20);

alter table public.meal_photos enable row level security;
create policy "photos rows select own" on public.meal_photos for select to authenticated using ((select auth.uid()) = user_id);
create policy "photos rows insert own" on public.meal_photos for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "photos rows update own" on public.meal_photos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "photos rows delete own" on public.meal_photos for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.meal_photos from anon, authenticated;
grant select, delete on public.meal_photos to authenticated;
grant insert (user_id, day, meal_type, storage_path, caption) on public.meal_photos to authenticated;
grant update (caption) on public.meal_photos to authenticated;

-- ---------------------------------------------------------------- weight and body measurements
-- Phase 4 (BODY LEVEL) will need "verified" weight. `source` and the separate server timestamps keep that possible:
-- clients cannot set `source` (it defaults to 'manual') and nothing in Phase 3 awards anything for weight.
create table public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  weight_kg numeric(5, 2) not null check (weight_kg between 20 and 500),
  source text not null default 'manual' check (source in ('manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day)
);
create trigger weight_logs_day before insert or update of day on public.weight_logs
  for each row execute function public.check_log_day();
create trigger weight_logs_touch before update on public.weight_logs
  for each row execute function public.touch_updated_at();

create table public.body_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  waist_cm numeric(5, 1) check (waist_cm is null or waist_cm between 5 and 300),
  chest_cm numeric(5, 1) check (chest_cm is null or chest_cm between 5 and 300),
  hips_cm numeric(5, 1) check (hips_cm is null or hips_cm between 5 and 300),
  arm_cm numeric(5, 1) check (arm_cm is null or arm_cm between 5 and 300),
  thigh_cm numeric(5, 1) check (thigh_cm is null or thigh_cm between 5 and 300),
  neck_cm numeric(5, 1) check (neck_cm is null or neck_cm between 5 and 300),
  source text not null default 'manual' check (source in ('manual')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day),
  check (num_nonnulls(waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, neck_cm) >= 1)
);
create trigger body_measurements_day before insert or update of day on public.body_measurements
  for each row execute function public.check_log_day();
create trigger body_measurements_touch before update on public.body_measurements
  for each row execute function public.touch_updated_at();

alter table public.weight_logs enable row level security;
alter table public.body_measurements enable row level security;
create policy "weight select own" on public.weight_logs for select to authenticated using ((select auth.uid()) = user_id);
create policy "weight delete own" on public.weight_logs for delete to authenticated using ((select auth.uid()) = user_id);
create policy "measure select own" on public.body_measurements for select to authenticated using ((select auth.uid()) = user_id);
create policy "measure delete own" on public.body_measurements for delete to authenticated using ((select auth.uid()) = user_id);
-- Writes go through log_weight / log_measurements, so no INSERT/UPDATE privilege or policy exists for clients.
revoke all on public.weight_logs, public.body_measurements from anon, authenticated;
grant select, delete on public.weight_logs, public.body_measurements to authenticated;

create or replace function public.log_weight(p_day date, p_weight_kg numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  insert into public.weight_logs (user_id, day, weight_kg) values (uid, p_day, p_weight_kg)
  on conflict (user_id, day) do update set weight_kg = excluded.weight_kg;
end $$;

-- Replaces the whole set of measurements for that day (omitted fields become empty).
create or replace function public.log_measurements(
  p_day date, p_waist numeric default null, p_chest numeric default null, p_hips numeric default null,
  p_arm numeric default null, p_thigh numeric default null, p_neck numeric default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  insert into public.body_measurements (user_id, day, waist_cm, chest_cm, hips_cm, arm_cm, thigh_cm, neck_cm)
  values (uid, p_day, p_waist, p_chest, p_hips, p_arm, p_thigh, p_neck)
  on conflict (user_id, day) do update set
    waist_cm = excluded.waist_cm, chest_cm = excluded.chest_cm, hips_cm = excluded.hips_cm,
    arm_cm = excluded.arm_cm, thigh_cm = excluded.thigh_cm, neck_cm = excluded.neck_cm;
end $$;

-- ---------------------------------------------------------------- workouts + XP
create table public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('strength', 'cardio', 'sport', 'flexibility', 'other')),
  title text not null check (char_length(title) between 1 and 80),
  duration_min integer not null check (duration_min between 1 and 600),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index workouts_user_day_idx on public.workouts(user_id, day);

alter table public.workouts enable row level security;
create policy "workouts select own" on public.workouts for select to authenticated using ((select auth.uid()) = user_id);
create policy "workouts delete own" on public.workouts for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.workouts from anon, authenticated;
grant select, delete on public.workouts to authenticated;

insert into public.xp_rules (source, amount, daily_cap) values ('workout', 20, 40);
alter table public.xp_events add column workout_id uuid unique references public.workouts(id) on delete cascade;

-- Replace award_xp (new signature; dropping the old one avoids an ambiguous overload). Same rules as 0003:
-- rolling 24h cap per source, advisory lock, idempotent via unique source-row links. Not callable by API roles.
drop function public.award_xp(uuid, text, uuid, uuid);
create or replace function public.award_xp(
  p_user uuid, p_source text,
  p_habit_completion_id uuid default null, p_goal_id uuid default null, p_workout_id uuid default null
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

  insert into public.xp_events (user_id, amount, source, habit_completion_id, goal_id, workout_id)
  values (p_user, r.amount, p_source, p_habit_completion_id, p_goal_id, p_workout_id)
  on conflict do nothing
  returning id into ins;

  return case when ins is null then 0 else r.amount end;
end $$;
revoke all on function public.award_xp(uuid, text, uuid, uuid, uuid) from public, anon, authenticated;

-- Server computes "today" itself; a past date (up to 30 days back) can be logged but earns no XP.
-- Workouts under 10 minutes are recorded but do not earn XP.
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

-- ---------------------------------------------------------------- function privileges
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.check_log_day() from public, anon, authenticated;
revoke all on function public.enforce_daily_row_limit() from public, anon, authenticated;
revoke all on function public.snapshot_meal_nutrition() from public, anon, authenticated;

revoke all on function public.search_foods(text, integer) from public, anon;
revoke all on function public.log_weight(date, numeric) from public, anon;
revoke all on function public.log_measurements(date, numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
revoke all on function public.log_workout(text, text, integer, text, date) from public, anon;
grant execute on function public.search_foods(text, integer) to authenticated;
grant execute on function public.log_weight(date, numeric) to authenticated;
grant execute on function public.log_measurements(date, numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;
grant execute on function public.log_workout(text, text, integer, text, date) to authenticated;
