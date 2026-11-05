import { AppShell } from "@/components/AppShell";
import { BodyVisionView } from "@/components/BodyVisionView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Body Vision" };

export default async function BodyVisionPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <BodyVisionView userId={userId} />
    </AppShell>
  );
}
