import { AppShell } from "@/components/AppShell";
import { LifestyleView } from "@/components/LifestyleView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lifestyle" };

export default async function LifestylePage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <LifestyleView userId={userId} />
    </AppShell>
  );
}
