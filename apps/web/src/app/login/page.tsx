import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!isSupabaseConfigured) redirect("/dashboard"); // demo mode has no sign-in screen
  const { error } = await searchParams;
  const notice =
    error === "confirmation_failed"
      ? "That confirmation link is invalid or expired. Sign in, or sign up again to get a new link."
      : undefined;
  return <AuthForm mode="login" notice={notice} />;
}
