-- LEVEL UP: Phase 1 schema. Every table has RLS enabled; users only touch their own rows.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  daily_step_goal integer not null default 8000 check (daily_step_goal between 1000 and 100000),
  created_at timestamptz not null default now()
);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  target_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index goals_user_idx on public.goals(user_id);

-- Append-only ledger for LIFE LEVEL. Total XP = sum(amount).
-- BODY LEVEL will use separate tables (Phase 4) and never reads this ledger.
create table public.xp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount > 0),
  source text not null check (char_length(source) between 1 and 60),
  created_at timestamptz not null default now()
);
create index xp_events_user_idx on public.xp_events(user_id);

create table public.daily_steps (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  steps integer not null check (steps >= 0),
  source text not null default 'manual',
  primary key (user_id, day)
);

alter table public.profiles enable row level security;
alter table public.goals enable row level security;
alter table public.xp_events enable row level security;
alter table public.daily_steps enable row level security;

create policy "profiles select own" on public.profiles for select using (auth.uid() = id);
create policy "profiles insert own" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles update own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "goals select own" on public.goals for select using (auth.uid() = user_id);
create policy "goals insert own" on public.goals for insert with check (auth.uid() = user_id);
create policy "goals update own" on public.goals for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "goals delete own" on public.goals for delete using (auth.uid() = user_id);

-- xp_events: users may read and append their own, never edit or delete (ledger integrity).
create policy "xp select own" on public.xp_events for select using (auth.uid() = user_id);
create policy "xp insert own" on public.xp_events for insert with check (auth.uid() = user_id);

create policy "steps select own" on public.daily_steps for select using (auth.uid() = user_id);
create policy "steps insert own" on public.daily_steps for insert with check (auth.uid() = user_id);
create policy "steps update own" on public.daily_steps for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Auto-create a profile on signup from user metadata.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 40), ''), 'Player'));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Private storage bucket for future body/meal photos (Phases 3-4). Path convention: {user_id}/...
insert into storage.buckets (id, name, public) values ('private-photos', 'private-photos', false)
on conflict (id) do nothing;

create policy "photos select own" on storage.objects for select
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos insert own" on storage.objects for insert
  with check (bucket_id = 'private-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos update own" on storage.objects for update
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos delete own" on storage.objects for delete
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = auth.uid()::text);
