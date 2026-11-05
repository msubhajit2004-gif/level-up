import { AppShell } from "@/components/AppShell";
import { HabitsView } from "@/components/HabitsView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Habits" };

export default async function HabitsPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <HabitsView userId={userId} />
    </AppShell>
  );
}
