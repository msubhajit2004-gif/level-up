import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export default function SignupPage() {
  if (!isSupabaseConfigured) redirect("/dashboard"); // demo mode has no sign-up screen
  return <AuthForm mode="signup" />;
}
