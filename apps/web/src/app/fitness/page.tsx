import { AppShell } from "@/components/AppShell";
import { FitnessView } from "@/components/FitnessView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fitness" };

export default async function FitnessPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <FitnessView userId={userId} />
    </AppShell>
  );
}
