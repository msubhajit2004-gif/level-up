import { AppShell } from "@/components/AppShell";
import { DashboardView } from "@/components/DashboardView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <DashboardView userId={userId} />
    </AppShell>
  );
}
