import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/env";

// Middleware routes to /dashboard; this is the fallback. Demo mode has no sign-in screen, so it opens on the Dashboard.
export default function Home() {
  redirect(isSupabaseConfigured ? "/login" : "/dashboard");
}
