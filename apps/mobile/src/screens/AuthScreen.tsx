import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { validateSignIn, validateSignUp, type FieldError } from "@levelup/shared";
import { Button, Field } from "../components/ui";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export function AuthScreen() {
  const [signup, setSignup] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const err = (f: string) => errors.find((e) => e.field === f)?.message;

  async function submit() {
    setFormError(null);
    setInfo(null);
    const found = signup ? validateSignUp({ email, password, displayName }) : validateSignIn({ email, password });
    setErrors(found);
    if (found.length) return;

    setBusy(true);
    try {
      if (signup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (error) throw error;
        if (!data.session) setInfo("Account created. Check your email to confirm, then sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1">
      <ScrollView contentContainerClassName="flex-grow justify-center p-6" keyboardShouldPersistTaps="handled">
        <View className="rounded-2xl border border-white/10 bg-white/5 p-6">
          <Text className="text-3xl font-bold text-white">
            LEVEL <Text className="text-brand-400">UP</Text>
          </Text>
          <Text className="mb-6 mt-1 text-sm text-white/50">{signup ? "Create your account" : "Welcome back"}</Text>

          {!isSupabaseConfigured && (
            <Text className="mb-4 rounded-xl border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-yellow-200">
              Supabase is not configured. Copy apps/mobile/.env.example to .env and set your project URL and anon key.
            </Text>
          )}

          {signup && <Field label="Display name" value={displayName} onChangeText={setDisplayName} error={err("displayName")} />}
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={err("email")} />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" error={err("password")} />

          {formError && <Text className="mb-3 text-sm text-red-300">{formError}</Text>}
          {info && <Text className="mb-3 text-sm text-brand-300">{info}</Text>}

          <Button label={busy ? "Please wait…" : signup ? "Create account" : "Sign in"} onPress={submit} disabled={busy || !isSupabaseConfigured} />
          <View className="mt-4">
            <Button
              variant="ghost"
              label={signup ? "I already have an account" : "Create an account"}
              onPress={() => {
                setSignup(!signup);
                setErrors([]);
                setFormError(null);
              }}
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
