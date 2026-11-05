import { AppShell } from "@/components/AppShell";
import { SettingsView } from "@/components/SettingsView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <SettingsView userId={userId} />
    </AppShell>
  );
}
