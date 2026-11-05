import { AppShell } from "@/components/AppShell";
import { ProgressView } from "@/components/ProgressView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Progress" };

export default async function ProgressPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <ProgressView userId={userId} />
    </AppShell>
  );
}
