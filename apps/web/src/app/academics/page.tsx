import { AppShell } from "@/components/AppShell";
import { AcademicsView } from "@/components/AcademicsView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Academics" };

export default async function AcademicsPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <AcademicsView userId={userId} />
    </AppShell>
  );
}
