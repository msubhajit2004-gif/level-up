import { AppShell } from "@/components/AppShell";
import { SelfCareView } from "@/components/SelfCareView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Self-care" };

export default async function SelfCarePage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <SelfCareView userId={userId} />
    </AppShell>
  );
}
