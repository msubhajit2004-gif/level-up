import type { SupabaseClient } from "@supabase/supabase-js";
import { DemoQuery } from "./engine";
import { callRpc } from "./rpc";
import { createDemoStorage } from "./storage";
import { seedUser, seedFreshUser } from "./seed";
import { type DemoUser, getDb, getSessionUserId, loadUsers, newUserId, putDb, saveUsers, setSession, flush, resetAllDemoData } from "./db";
import type { Env } from "./env";
import { rows } from "./env";

/**
 * DEMO AUTHENTICATION: accounts live only in this browser's localStorage and passwords are stored in plain text. It exists so the
 * preview can be explored without a backend. It provides NO security and must never be used for real data.
 */
export const DEMO_EMAIL = "demo@levelup.app";
export const DEMO_PASSWORD = "demo1234";

function currentEnv(): Env | null {
  const id = getSessionUserId();
  return id ? { userId: id, db: getDb(id), now: () => new Date() } : null;
}

const toUser = (u: DemoUser) => ({ id: u.id, email: u.email, user_metadata: { display_name: u.display_name }, app_metadata: {}, aud: "authenticated", created_at: u.created_at });
const sessionFor = (u: DemoUser) => ({ access_token: "demo", refresh_token: "demo", expires_in: 3600, token_type: "bearer", user: toUser(u) });
const authError = (message: string) => Object.assign(new Error(message), { status: 400, name: "AuthApiError" });

async function createAccount(email: string, password: string, displayName: string): Promise<DemoUser> {
  const user: DemoUser = { id: newUserId(), email: email.trim().toLowerCase(), password, display_name: displayName.trim() || "Explorer", created_at: new Date().toISOString() };
  putDb(user.id, await seedUser(user.id, user.display_name));
  saveUsers([...loadUsers(), user]);
  flush();
  return user;
}

/** Creates the sample account on first use so "Use the sample account" always works. */
export async function ensureSampleAccount(): Promise<DemoUser> {
  return loadUsers().find((u) => u.email === DEMO_EMAIL) ?? (await createAccount(DEMO_EMAIL, DEMO_PASSWORD, "Alex"));
}

/** Resets demo data to a clean slate: 0 XP, Level 1, uncompleted habits, 0 steps. */
export async function resetToFreshAccount(displayName: string = "You"): Promise<void> {
  resetAllDemoData();
  const user: DemoUser = {
    id: newUserId(),
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    display_name: displayName.trim() || "You",
    created_at: new Date().toISOString(),
  };
  putDb(user.id, await seedFreshUser(user.id, user.display_name));
  saveUsers([user]);
  setSession(user.id);
  flush();
  emit("SIGNED_IN", user);
}

/** Resets demo data to the rich Level 9 showcase profile (Alex). */
export async function resetToShowcaseAccount(): Promise<void> {
  resetAllDemoData();
  const user: DemoUser = {
    id: newUserId(),
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    display_name: "Alex",
    created_at: new Date().toISOString(),
  };
  putDb(user.id, await seedUser(user.id, user.display_name));
  saveUsers([user]);
  setSession(user.id);
  flush();
  emit("SIGNED_IN", user);
}

const listeners = new Set<(event: string, session: unknown) => void>();
const emit = (event: string, u: DemoUser | null) => listeners.forEach((fn) => fn(event, u ? sessionFor(u) : null));

const auth = {
  async getUser() {
    const id = getSessionUserId();
    const u = id ? loadUsers().find((x) => x.id === id) : undefined;
    return { data: { user: u ? toUser(u) : null }, error: null };
  },
  async getSession() {
    const id = getSessionUserId();
    const u = id ? loadUsers().find((x) => x.id === id) : undefined;
    return { data: { session: u ? sessionFor(u) : null }, error: null };
  },
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const e = email.trim().toLowerCase();
    if (e === DEMO_EMAIL) await ensureSampleAccount();
    const u = loadUsers().find((x) => x.email === e && x.password === password);
    if (!u) return { data: { user: null, session: null }, error: authError("Invalid login credentials") };
    setSession(u.id);
    emit("SIGNED_IN", u);
    return { data: { user: toUser(u), session: sessionFor(u) }, error: null };
  },
  async signUp({ email, password, options }: { email: string; password: string; options?: { data?: { display_name?: string } } }) {
    const e = email.trim().toLowerCase();
    if (loadUsers().some((x) => x.email === e)) return { data: { user: null, session: null }, error: authError("User already registered") };
    if (password.length < 6) return { data: { user: null, session: null }, error: authError("Password should be at least 6 characters") };
    const u = await createAccount(e, password, options?.data?.display_name ?? "");
    setSession(u.id);
    emit("SIGNED_IN", u);
    return { data: { user: toUser(u), session: sessionFor(u) }, error: null };
  },
  async signOut() {
    flush();
    setSession(null);
    emit("SIGNED_OUT", null);
    return { error: null };
  },
  onAuthStateChange(cb: (event: string, session: unknown) => void) {
    listeners.add(cb);
    return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
  },
  async exchangeCodeForSession() {
    return { data: { session: null, user: null }, error: authError("Email links are not used in demo mode") };
  },
};

const storage = createDemoStorage(() => {
  const env = currentEnv();
  return env
    ? { userId: env.userId, db: env.db, knownPaths: () => [...rows(env, "meal_photos"), ...rows(env, "body_photos")].map((r) => r.storage_path as string) }
    : null;
});

/** The stand-in for the Supabase browser client: same surface the shared API layer uses, backed by this browser's demo data. */
export function createDemoClient(): SupabaseClient {
  const client = {
    from: (table: string) => new DemoQuery(currentEnv, table),
    rpc: (name: string, args?: Record<string, unknown>) => callRpc(currentEnv(), name, args),
    auth,
    storage,
  };
  return client as unknown as SupabaseClient;
}
