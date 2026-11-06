import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Emulates the parts of Supabase our migrations depend on (roles, auth.users, auth.uid(),
 * storage.buckets/objects + RLS, default grants) on real Postgres (PGlite), then applies the
 * actual migration files. This is an emulation: it proves our SQL/RLS logic, not Supabase's
 * hosted auth/storage services.
 */
export const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id), name text, owner uuid
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end $$;

grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;
-- Supabase default privileges: API roles get everything; RLS is the gate.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
`;

const BASE = join(import.meta.dirname, "..");

/** Bare names resolve to migrations/; paths like "seed/foods/001_foods.sql" resolve relative to supabase/. */
export async function createDb(files: string[]): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of files) {
    const path = f.includes("/") ? join(BASE, f) : join(BASE, "migrations", f);
    await db.exec(readFileSync(path, "utf8"));
  }
  return db;
}

export type Actor = { kind: "admin" } | { kind: "anon" } | { kind: "user"; id: string };

/** Run a query as a given Supabase-style role. Always resets afterwards. */
export async function as<T = Record<string, unknown>>(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<{ rows: T[]; affectedRows?: number }> {
  await db.exec("reset role;");
  if (actor.kind === "user") {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [actor.id]);
    await db.exec("set role authenticated;");
  } else if (actor.kind === "anon") {
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.exec("set role anon;");
  }
  try {
    return (await db.query<T>(sql, params)) as { rows: T[]; affectedRows?: number };
  } finally {
    await db.exec("reset role;");
  }
}

export async function signUp(db: PGlite, email: string, meta: unknown = {}): Promise<string> {
  const r = await as<{ id: string }>(
    db,
    { kind: "admin" },
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id",
    [email, JSON.stringify(meta)],
  );
  return r.rows[0].id;
}
