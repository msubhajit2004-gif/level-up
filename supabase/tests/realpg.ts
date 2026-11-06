import EmbeddedPostgres from "embedded-postgres";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { SUPABASE_STUB } from "./harness";

/**
 * A real, throwaway PostgreSQL server (separate OS processes and real connections), for tests that need true concurrency.
 * It lives in a temp folder on a random local port and is deleted afterwards. It is never pointed at any real database.
 * The Supabase pieces the migrations need (roles, auth.users, auth.uid()) come from the same stub the PGlite harness uses.
 */
const BASE = join(import.meta.dirname, "..");

export interface RealPg {
  pool: pg.Pool;
  /** Run SQL as a signed-in user in its own transaction on its own connection, like one API request. */
  asUser<T extends pg.QueryResultRow = Record<string, unknown>>(userId: string, sql: string, params?: unknown[]): Promise<pg.QueryResult<T>>;
  /** Run SQL as the database owner (setup and assertions only). */
  admin<T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<pg.QueryResult<T>>;
  signUp(email: string, meta?: unknown): Promise<string>;
  stop(): Promise<void>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

export async function startRealPg(migrationFiles: string[], maxConnections = 60): Promise<RealPg> {
  const dir = mkdtempSync(join(tmpdir(), "levelup-pg-"));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: join(dir, "data"),
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
    postgresFlags: [`-c`, `max_connections=${maxConnections + 20}`],
  });
  await server.initialise();
  await server.start();
  await server.createDatabase("levelup");

  const pool = new pg.Pool({ host: "127.0.0.1", port, user: "postgres", password: "postgres", database: "levelup", max: maxConnections });
  const admin = <T extends pg.QueryResultRow = Record<string, unknown>>(sql: string, params: unknown[] = []) => pool.query<T>(sql, params);

  await pool.query(SUPABASE_STUB);
  for (const f of migrationFiles) await pool.query(readFileSync(f.includes("/") ? join(BASE, f) : join(BASE, "migrations", f), "utf8"));

  const asUser = async <T extends pg.QueryResultRow = Record<string, unknown>>(userId: string, sql: string, params: unknown[] = []) => {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
      const r = await c.query<T>(sql, params);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  };

  return {
    pool,
    asUser,
    admin,
    signUp: async (email, meta = {}) =>
      (await admin<{ id: string }>("insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id", [email, JSON.stringify(meta)])).rows[0].id,
    stop: async () => {
      await pool.end().catch(() => undefined);
      await server.stop().catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
