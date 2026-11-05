import { AppShell } from "@/components/AppShell";
import { MindView } from "@/components/MindView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mind" };

export default async function MindPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <MindView userId={userId} />
    </AppShell>
  );
}
