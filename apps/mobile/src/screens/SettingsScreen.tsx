import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { DELETE_CONFIRMATION, deleteMyAccount, updateDisplayName, validateDisplayName } from "@levelup/shared";
import { Button, Field, GlassCard, PageTitle } from "../components/ui";
import { useAction, useDashboard } from "../lib/hooks";
import { supabase } from "../lib/supabase";
import { useToastStore } from "../store/toast";

export function SettingsScreen({ userId }: { userId: string }) {
  const toast = useToastStore((s) => s.push);
  const dash = useDashboard(userId);
  const email = useQuery({ queryKey: ["email", userId], queryFn: async () => (await supabase.auth.getUser()).data.user?.email ?? "" });
  const [name, setName] = useState("");
  const [nameErr, setNameErr] = useState<string | undefined>();
  const [confirm, setConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const saveName = useAction((v: string) => updateDisplayName(supabase, userId, v), () => {
    setName("");
    return "Display name saved";
  });

  async function remove() {
    setDeleting(true);
    try {
      await deleteMyAccount(supabase, userId);
      await supabase.auth.signOut();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not delete the account");
      setDeleting(false);
    }
  }

  const profile = dash.data?.profile;
  return (
    <ScrollView contentContainerClassName="p-5 pb-24" keyboardShouldPersistTaps="handled">
      <PageTitle title="Settings" subtitle="Your profile and your account." />

      <GlassCard title="Profile">
        <View className="mb-3 gap-1">
          <Text className="text-sm text-white/60">Email: <Text className="text-white">{email.data || "…"}</Text></Text>
          <Text className="text-sm text-white/60">Display name: <Text className="text-white">{profile?.display_name ?? "…"}</Text></Text>
          <Text className="text-sm text-white/60">Timezone: <Text className="text-white">{profile?.timezone ?? "…"}</Text></Text>
        </View>
        <Field label="New display name" value={name} onChangeText={setName} error={nameErr} />
        <Button label="Save" disabled={saveName.isPending} onPress={() => { const e = validateDisplayName(name); setNameErr(e ?? undefined); if (!e) saveName.mutate(name); }} />
        <Text className="mt-3 text-xs text-white/30">Your timezone follows your device and decides when your "today" starts. To protect the daily XP rules it can change at most once every 24 hours.</Text>
      </GlassCard>

      <GlassCard title="Your data">
        <Text className="text-sm text-white/60">Downloading a full export of your data is available in the web app (Settings page).</Text>
      </GlassCard>

      <GlassCard title="Session">
        <Button variant="ghost" label="Sign out" onPress={() => supabase.auth.signOut()} />
      </GlassCard>

      <GlassCard title="Delete account">
        <Text className="mb-3 text-sm text-white/60">This permanently deletes your account, all your data and your stored photos. It cannot be undone.</Text>
        <Field label={`Type ${DELETE_CONFIRMATION} to confirm`} value={confirm} onChangeText={setConfirm} autoCapitalize="characters" autoCorrect={false} />
        <Button label={deleting ? "Deleting…" : "Delete my account forever"} onPress={remove} disabled={confirm !== DELETE_CONFIRMATION || deleting} />
      </GlassCard>
    </ScrollView>
  );
}
