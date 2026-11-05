"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { DELETE_CONFIRMATION, deleteMyAccount, exportMyData, updateDisplayName, validateDisplayName } from "@levelup/shared";
import { TextEffectsEditor } from "@/components/TextEffectsEditor";
import { Card, PageTitle } from "@/components/ui";
import { resetAllDemoData } from "@/demo/db";
import { useAction, useDashboard, useSupabase } from "@/lib/hooks";
import { useToastStore } from "@/store/toast";
import { isSupabaseConfigured } from "@/lib/supabase/env";

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-xs font-medium text-white/65">{label}</dt>
      <dd className="min-w-0 break-words text-sm font-medium sm:text-right">{value}</dd>
    </div>
  );
}

export function SettingsView({ userId }: { userId: string }) {
  const supabase = useSupabase();
  const router = useRouter();
  const toast = useToastStore((s) => s.push);
  const dash = useDashboard(userId);

  const [name, setName] = useState("");
  const [nameErr, setNameErr] = useState<string | null>(null);
  const saveName = useAction((v: string) => updateDisplayName(supabase, userId, v), () => {
    setName("");
    return "Display name saved";
  });

  const [busy, setBusy] = useState<"export" | "delete" | null>(null);
  const [confirm, setConfirm] = useState("");

  async function download() {
    setBusy("export");
    try {
      const data = await exportMyData(supabase, userId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `level-up-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast("success", "Export downloaded (photo files are not included)");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy("delete");
    try {
      await deleteMyAccount(supabase, userId);
      await supabase.auth.signOut();
      router.replace("/login");
      router.refresh();
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Could not delete the account");
      setBusy(null);
    }
  }

  function submitName(e: FormEvent) {
    e.preventDefault();
    const err = validateDisplayName(name);
    setNameErr(err);
    if (!err) saveName.mutate(name);
  }

  function resetDemo() {
    if (!window.confirm("Reset the demo? This removes all demo data from this browser and restores the sample data.")) return;
    resetAllDemoData();
    window.location.assign("/dashboard"); // a full reload restarts the sample account cleanly
  }

  const profile = dash.data?.profile;
  return (
    <>
      <PageTitle title="Settings" />
      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Profile">
          <dl className="divide-y divide-white/10 border-y border-white/10">
            <Field label="Display name" value={profile?.display_name ?? "…"} />
            <Field label="Timezone" value={profile?.timezone ?? "…"} />
          </dl>
          <form onSubmit={submitName} noValidate className="mt-4">
            <label className="label" htmlFor="new-display-name">Change display name</label>
            <div className="mt-1 flex gap-2">
              <input id="new-display-name" className="input" aria-label="New display name" placeholder="New display name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn shrink-0 whitespace-nowrap" disabled={saveName.isPending}>Save</button>
            </div>
          </form>
          {nameErr && <p className="mt-1 text-xs text-red-300">{nameErr}</p>}
          <p className="mt-3 text-xs text-white/65">Your timezone follows your device and sets when your day starts. It can change once every 24 hours.</p>
        </Card>

        <Card title="Your data">
          <p className="mb-4 text-sm text-white/75">Download your habits, goals, logs, journal, XP and badges as one JSON file. Photo files are not included.</p>
          <button className="btn w-full sm:w-auto" disabled={busy !== null} onClick={download}>{busy === "export" ? "Preparing…" : "Download my data"}</button>
        </Card>

        <Card title="Text effects" className="lg:col-span-2">
          <TextEffectsEditor />
        </Card>

        {!isSupabaseConfigured && (
          <Card title="Demo data" className="lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-sm text-white/75">
                Demo mode: sample data stored only in this browser. There is no sign-in, so if this site is put on the public internet, anyone can open it and use its AI features with your server&apos;s API key, and data kept in a browser is not private. Keep it on your own computer or network, or add sign-in first.
              </p>
              <button type="button" onClick={resetDemo} className="btn-ghost shrink-0">Reset demo data</button>
            </div>
          </Card>
        )}

        {isSupabaseConfigured && (
          <Card title="Delete account" className="!border-red-500/30 lg:col-span-2">
            <p className="mb-3 max-w-2xl text-sm text-white/75">This permanently deletes your account, data and photos. It cannot be undone. Download your data first if you want a copy.</p>
            <label className="label max-w-sm">
              Type <strong className="text-white">{DELETE_CONFIRMATION}</strong> to confirm
              <input className="input mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </label>
            <button
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-red-500/50 px-4 py-2.5 text-sm font-semibold text-red-200 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
              disabled={confirm !== DELETE_CONFIRMATION || busy !== null}
              onClick={remove}
            >
              {busy === "delete" ? "Deleting…" : "Delete my account forever"}
            </button>
          </Card>
        )}
      </div>
    </>
  );
}
