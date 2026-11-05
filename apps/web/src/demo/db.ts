import { USER_TABLES } from "./rules";
import { type Row, uuid } from "./util";

/** Demo accounts and data live ONLY in this browser (localStorage). Nothing is sent anywhere. */
export interface DemoUser {
  id: string;
  email: string;
  /** Stored in plain text on purpose: this is demo authentication, NOT security. */
  password: string;
  display_name: string;
  created_at: string;
}

export interface UserDb {
  tables: Record<string, Row[]>;
  /** Uploaded photo data (path -> data URL). Seeded photos are drawn on demand and are not stored. */
  files: Record<string, string>;
}

import { DEMO_COOKIE } from "./cookie";
export { DEMO_COOKIE };
const USERS_KEY = "levelup-demo-users-v1";
const SESSION_KEY = "levelup-demo-session-v1";
const DB_PREFIX = "levelup-demo-db-v1-";

// Falls back to memory when localStorage is unavailable (private windows, blocked storage, server rendering).
const memory = new Map<string, string>();
function read(key: string): string | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem(key);
  } catch {
    /* fall through to memory */
  }
  return memory.get(key) ?? null;
}
function write(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value);
      return;
    }
  } catch {
    /* quota or blocked: keep it in memory for this session */
  }
  memory.set(key, value);
}
function remove(key: string): void {
  memory.delete(key);
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export const emptyDb = (): UserDb => ({ tables: Object.fromEntries(USER_TABLES.map((t) => [t, [] as Row[]])), files: {} });

// ---------------------------------------------------------------- users + session
export function loadUsers(): DemoUser[] {
  try {
    return JSON.parse(read(USERS_KEY) ?? "[]") as DemoUser[];
  } catch {
    return [];
  }
}
export const saveUsers = (users: DemoUser[]) => write(USERS_KEY, JSON.stringify(users));

export function getSessionUserId(): string | null {
  const id = read(SESSION_KEY);
  return id && loadUsers().some((u) => u.id === id) ? id : null;
}

function setCookie(value: string | null): void {
  if (typeof document === "undefined") return;
  document.cookie = value
    ? `${DEMO_COOKIE}=${value}; path=/; max-age=31536000; SameSite=Lax`
    : `${DEMO_COOKIE}=; path=/; max-age=0; SameSite=Lax`;
}

/** The browser holds the real session; the cookie only lets the server decide which pages to render. */
export function setSession(userId: string | null): void {
  if (userId) write(SESSION_KEY, userId);
  else remove(SESSION_KEY);
  setCookie(userId);
}
export const clearDemoCookie = () => setCookie(null);

export function readDemoCookie(): string | null {
  if (typeof document === "undefined") return null;
  const m = new RegExp(`(?:^|; )${DEMO_COOKIE}=([^;]*)`).exec(document.cookie);
  return m ? decodeURIComponent(m[1]) : null;
}

// ---------------------------------------------------------------- per-user data
const cache = new Map<string, UserDb>();

export function getDb(userId: string): UserDb {
  let db = cache.get(userId);
  if (!db) {
    try {
      const raw = read(DB_PREFIX + userId);
      db = raw ? (JSON.parse(raw) as UserDb) : emptyDb();
    } catch {
      db = emptyDb();
    }
    for (const t of USER_TABLES) db.tables[t] ??= [];
    cache.set(userId, db);
  }
  return db;
}

export function putDb(userId: string, db: UserDb): void {
  cache.set(userId, db);
  persist(userId);
}

let timer: ReturnType<typeof setTimeout> | undefined;
const dirty = new Set<string>();
export function persist(userId: string): void {
  dirty.add(userId);
  clearTimeout(timer);
  timer = setTimeout(flush, 150);
}
export function flush(): void {
  for (const id of dirty) {
    const db = cache.get(id);
    if (db) write(DB_PREFIX + id, JSON.stringify(db));
  }
  dirty.clear();
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flush);

export function deleteUser(userId: string): void {
  cache.delete(userId);
  dirty.delete(userId);
  remove(DB_PREFIX + userId);
  saveUsers(loadUsers().filter((u) => u.id !== userId));
}

/** Wipes every demo account and all demo data from this browser. */
export function resetAllDemoData(): void {
  for (const u of loadUsers()) remove(DB_PREFIX + u.id);
  remove(USERS_KEY);
  remove(SESSION_KEY);
  cache.clear();
  dirty.clear();
  setCookie(null);
}

export const newUserId = uuid;
