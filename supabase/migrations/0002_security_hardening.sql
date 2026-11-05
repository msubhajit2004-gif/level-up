-- LEVEL UP: Phase 1 security hardening. Safe to run on top of 0001 (fresh or already applied).

-- 1. xp_events: clients must NOT insert XP. With the 0001 policy any user could write
--    `insert into xp_events (user_id, amount, source) values (me, 1000000, 'x')` and set their own
--    LIFE LEVEL. XP will be awarded only by server-side (security definer) functions in Phase 2.
drop policy if exists "xp insert own" on public.xp_events;

-- 2. profiles are created by the signup trigger only; no client INSERT needed.
drop policy if exists "profiles insert own" on public.profiles;

-- 3. Recreate remaining policies: scoped `to authenticated` (anon gets nothing) and using
--    (select auth.uid()) so Postgres evaluates it once per query, not once per row.
drop policy if exists "profiles select own" on public.profiles;
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles select own" on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy "profiles update own" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "goals select own" on public.goals;
drop policy if exists "goals insert own" on public.goals;
drop policy if exists "goals update own" on public.goals;
drop policy if exists "goals delete own" on public.goals;
create policy "goals select own" on public.goals for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "goals insert own" on public.goals for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "goals update own" on public.goals for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "goals delete own" on public.goals for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "xp select own" on public.xp_events;
create policy "xp select own" on public.xp_events for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "steps select own" on public.daily_steps;
drop policy if exists "steps insert own" on public.daily_steps;
drop policy if exists "steps update own" on public.daily_steps;
create policy "steps select own" on public.daily_steps for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "steps insert own" on public.daily_steps for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "steps update own" on public.daily_steps for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 4. Defense in depth: anon never needs these tables; authenticated gets only the privileges it uses.
revoke all on public.profiles, public.goals, public.xp_events, public.daily_steps from anon;
revoke insert, update, delete on public.xp_events from authenticated;
revoke insert, delete on public.profiles from authenticated;
-- Only these profile columns are user-editable (not id / created_at).
revoke update on public.profiles from authenticated;
grant update (display_name, daily_step_goal) on public.profiles to authenticated;

-- 5. daily_steps integrity: sane upper bound and a known set of sources.
alter table public.daily_steps drop constraint if exists daily_steps_steps_max;
alter table public.daily_steps add constraint daily_steps_steps_max check (steps <= 200000);
alter table public.daily_steps drop constraint if exists daily_steps_source_check_v2;
alter table public.daily_steps add constraint daily_steps_source_check_v2
  check (source in ('manual', 'health_connect'));

-- 6. Signup trigger: empty search_path with fully-qualified names, and not executable by API roles.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 40), ''), 'Player')
  );
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 7. Photo bucket: images only, 10 MB cap; policies scoped to authenticated.
update storage.buckets
  set file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
  where id = 'private-photos';

drop policy if exists "photos select own" on storage.objects;
drop policy if exists "photos insert own" on storage.objects;
drop policy if exists "photos update own" on storage.objects;
drop policy if exists "photos delete own" on storage.objects;
create policy "photos select own" on storage.objects for select to authenticated
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'private-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos update own" on storage.objects for update to authenticated
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'private-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'private-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
