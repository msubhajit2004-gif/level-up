/** Name of the cookie that marks a demo session. It is only ever read when Supabase is NOT configured. */
export const DEMO_COOKIE = "levelup-demo";

/**
 * Stands in for the user id on the very first demo visit, before this browser has a sample session. The page renders its loading
 * state, AppShell starts the sample account, and the server then re-renders with the real id. It is never used as a real id.
 */
export const DEMO_PENDING_ID = "00000000-0000-4000-8000-000000000000";
