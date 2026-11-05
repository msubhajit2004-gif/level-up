import { AppShell } from "@/components/AppShell";
import { GoalsView } from "@/components/GoalsView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Goals" };

export default async function GoalsPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <GoalsView userId={userId} />
    </AppShell>
  );
}
