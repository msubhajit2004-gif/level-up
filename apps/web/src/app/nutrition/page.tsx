import { AppShell } from "@/components/AppShell";
import { NutritionView } from "@/components/NutritionView";
import { requireUserId } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nutrition" };

export default async function NutritionPage() {
  const userId = await requireUserId();
  return (
    <AppShell userId={userId}>
      <NutritionView userId={userId} />
    </AppShell>
  );
}
