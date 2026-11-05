import { createBrowserClient } from "@supabase/ssr";
import { createDemoClient } from "@/demo/client";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "./env";

/**
 * With credentials this is the real Supabase browser client. Without them (and ONLY without them) it is the in-browser demo
 * backend, so the website can be previewed before a project exists. `isSupabaseConfigured` is fixed at build time, so a build
 * made with credentials never contains a reachable demo path.
 */
export function createClient() {
  if (!isSupabaseConfigured) return createDemoClient();
  return createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}
