import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEMO_COOKIE, DEMO_PENDING_ID } from "@/demo/cookie";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Server-side guard for pages (defense in depth behind proxy.ts). Returns the signed-in user's id. */
export async function requireUserId(): Promise<string> {
  if (!isSupabaseConfigured) {
    // DEMO MODE ONLY: the browser holds the demo session; the cookie just tells the server which page to render.
    // No session yet (first visit): hand back a placeholder; AppShell then starts the sample session in the browser.
    const id = (await cookies()).get(DEMO_COOKIE)?.value;
    return id && UUID.test(id) ? id : DEMO_PENDING_ID;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return user.id;
}
