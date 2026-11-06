"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { FxText } from "@/components/FxText";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { syncTimezone, unlockAndDescribeAchievements } from "@levelup/shared";
import { useToastStore } from "@/store/toast";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/demo/client";
import { DEMO_PENDING_ID } from "@/demo/cookie";
import { getSessionUserId } from "@/demo/db";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { useSupabase } from "@/lib/hooks";
import { LevelSwitch, useLevelMode } from "@/components/LevelMode";
import { PenaltySync } from "@/components/PenaltySync";

/** Inline 24px stroke icons: no icon dependency, inherit the text colour. */
const ICONS: Record<string, ReactNode> = {
  dashboard: <path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z" />,
  habits: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM8 12.5l2.7 2.7L16 9.5" />,
  goals: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM12 16.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM12 13a1 1 0 100-2 1 1 0 000 2z" />,
  fitness: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  nutrition: <path d="M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-2.2 1.6-3 4-3 7h3v11" />,
  "body-vision": <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z" />,
  academics: <path d="M4 5a2 2 0 012-2h13v15H6a2 2 0 00-2 2zM4 20a2 2 0 002 2h13v-4" />,
  lifestyle: <path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" />,
  mind: <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM8.5 14.5S9.7 16.5 12 16.5s3.5-2 3.5-2M9 9.5v.5M15 9.5v.5" />,
  selfcare: <path d="M12 20.5S4 15.8 4 9.8A4.3 4.3 0 018 5.5c1.7 0 3.2 1 4 2.5.8-1.5 2.3-2.5 4-2.5a4.3 4.3 0 014 4.3c0 6-8 10.7-8 10.7z" />,
  progress: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  settings: <path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 7a2 2 0 100 .01M8 17a2 2 0 100 .01" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  signout: <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />,
};

function Icon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function Logo({ className = "text-xl" }: { className?: string }) {
  const { mode } = useLevelMode();
  return (
    <Link href="/dashboard" className={`${className} font-semibold tracking-tight`}>
      LEVEL <span className="text-neon-400">{mode === "down" ? "DOWN" : "UP"}</span>
    </Link>
  );
}

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard" },
  { href: "/habits", label: "Habits", icon: "habits" },
  { href: "/goals", label: "Goals", icon: "goals" },
  { href: "/fitness", label: "Fitness", icon: "fitness" },
  { href: "/nutrition", label: "Nutrition", icon: "nutrition" },
  { href: "/body-vision", label: "Body Vision", icon: "body-vision" },
  { href: "/academics", label: "Academics", icon: "academics" },
  { href: "/lifestyle", label: "Lifestyle", icon: "lifestyle" },
  { href: "/mind", label: "Mind", icon: "mind" },
  { href: "/selfcare", label: "Self-care", icon: "selfcare" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

/** The four destinations pinned to the mobile tab bar; everything else lives in the "More" sheet. */
const PRIMARY = new Set<string>(["/dashboard", "/habits", "/fitness", "/nutrition"]);

export function AppShell({ userId, children }: { userId: string; children: ReactNode }) {
  const supabase = useSupabase();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const synced = useRef(false);
  const starting = useRef(false);
  const ready = useRef(isSupabaseConfigured);
  const toast = useToastStore((s) => s.push);
  const [moreOpen, setMoreOpen] = useState(false);
  // Demo mode only: wait until the browser has the sample session that matches the page before any data is requested.
  const [demoReady, setDemoReady] = useState(isSupabaseConfigured);
  const [startError, setStartError] = useState<string | null>(null);
  useEffect(() => {
    if (isSupabaseConfigured) return;
    if (userId !== DEMO_PENDING_ID && getSessionUserId() === userId) {
      starting.current = false;
      ready.current = true;
      setStartError(null);
      setDemoReady(true);
      return;
    }
    // First visit, cleared storage or a stale cookie: there is no sign-in screen in demo mode, so open the sample account here
    // and let the server re-render with its session. Tried once per mismatch so a failure can never loop.
    if (starting.current) {
      if (userId !== DEMO_PENDING_ID) setStartError("The demo could not start. Use Reset demo or reload the page.");
      return;
    }
    starting.current = true;
    setDemoReady(false);
    supabase.auth
      .signInWithPassword({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
      .then(({ error }) => {
        if (error) throw error;
        router.refresh();
        // The refresh normally swaps in the real user id within a moment; if it never does, say so instead of waiting forever.
        setTimeout(() => !ready.current && setStartError("The demo could not start. Use Reset demo or reload the page."), 10_000);
      })
      .catch((e: unknown) => setStartError(e instanceof Error ? e.message : "The demo could not start."));
  }, [userId, router, supabase]);

  // The server computes "today" and daily XP caps in the stored timezone, so keep it equal to the device's.
  useEffect(() => {
    if (!demoReady || synced.current) return;
    synced.current = true;
    syncTimezone(supabase, userId)
      .then((changed) => {
        if (changed) void qc.invalidateQueries();
      })
      .catch(() => undefined);
    // Announce newly earned badges once per visit (the server decides what is earned; this only reads the result).
    unlockAndDescribeAchievements(supabase)
      .then((titles) => titles.forEach((t) => toast("success", `Achievement unlocked: ${t}`)))
      .catch(() => undefined); // best effort: failures are visible on the Progress page
  }, [supabase, userId, qc, toast, demoReady]);

  // Close the "More" sheet on navigation and on Escape; lock page scroll while it is open.
  useEffect(() => setMoreOpen(false), [pathname]);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [moreOpen]);

  async function signOut() {
    await supabase.auth.signOut();
    qc.clear();
    router.replace("/login");
    router.refresh();
  }

  const active = (href: string) => pathname === href;
  const current = NAV.find((n) => active(n.href));
  const onMoreRoute = !!current && !PRIMARY.has(current.href);
  // Demo mode has no sign-in screen to return to, so there is nothing to sign out of; with a backend, sign-out is always shown.
  const canSignOut = isSupabaseConfigured;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* Desktop: a compact glass sidebar with every page (and sign-out when there is a real account). */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-white/[0.08] bg-[#0f0f10] px-3 py-5 lg:flex">
        <div className="px-2 pb-5">
          <Logo className="text-2xl" />
          <LevelSwitch className="mt-3" />
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Main">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={`relative flex items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                active(n.href)
                  ? "border-white/10 bg-[#232325] text-white shadow-hi before:absolute before:inset-y-2 before:-left-px before:w-0.5 before:rounded-full before:bg-neon-400"
                  : "border-transparent text-white/70 hover:bg-white/[0.07] hover:text-white"
              }`}
            >
              <Icon name={n.icon} className={`h-[18px] w-[18px] shrink-0 ${active(n.href) ? "text-neon-400" : ""}`} />
              <FxText fx="nav.sidebar" label="Navigation: sidebar links">{n.label}</FxText>
            </Link>
          ))}
        </nav>
        {canSignOut && (
          <button onClick={signOut} className="btn-ghost mt-3 w-full justify-start gap-3">
            <Icon name="signout" className="h-[18px] w-[18px]" />
            Sign out
          </button>
        )}
      </aside>

      {demoReady && <PenaltySync userId={userId} />}
      <div className="min-w-0">
        {/* Tablet / mobile: a slim glass top bar. */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.08] bg-[#0f0f10] px-4 lg:hidden">
          <Logo />
          <LevelSwitch className="ml-3" />
          <span className="ml-auto truncate pl-3 text-sm font-medium text-white/70">{current?.label}</span>
        </header>

        <div className="mx-auto w-full max-w-6xl px-4 pb-32 pt-4 sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
          <main id="main" tabIndex={-1} className="outline-none">
            {demoReady ? (
              children
            ) : startError ? (
              <p className="text-sm text-red-300" role="alert">{startError}</p>
            ) : (
              <p className="text-sm text-white/65" role="status">Opening your dashboard…</p>
            )}
          </main>
        </div>
      </div>

      {/* Tablet / mobile: a floating pill tab bar. "More" opens the sheet with every other page. */}
      <nav
        className="fixed inset-x-3 z-30 mx-auto max-w-md lg:hidden"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        aria-label="Primary"
      >
        <ul className="glass grid grid-cols-5 gap-1 !rounded-full p-1.5">
          {NAV.filter((n) => PRIMARY.has(n.href)).map((n) => (
            <li key={n.href}>
              <Link
                href={n.href}
                aria-current={active(n.href) ? "page" : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-semibold transition ${
                  active(n.href) ? "bg-neon-400 text-on-neon" : "text-white/70 hover:text-white"
                }`}
              >
                <Icon name={n.icon} className="h-[18px] w-[18px]" />
                <FxText fx="nav.mobile" label="Navigation: phone tab bar and menu">{n.label}</FxText>
              </Link>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              className={`flex min-h-12 w-full flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-semibold transition ${
                onMoreRoute ? "bg-neon-400 text-on-neon" : "text-white/70 hover:text-white"
              }`}
            >
              <Icon name="more" className="h-[18px] w-[18px]" />
              More
            </button>
          </li>
        </ul>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="All pages">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/60" onClick={() => setMoreOpen(false)} />
          <div className="glass safe-bottom absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto !rounded-b-none !rounded-t-3xl !bg-[#0a0c10]/90 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-white/80">All pages</p>
              <button type="button" onClick={() => setMoreOpen(false)} className="btn-ghost !min-h-10 !px-2.5" aria-label="Close menu">
                <Icon name="close" />
              </button>
            </div>
            <nav className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="All pages">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active(n.href) ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 text-sm font-medium transition ${
                    active(n.href) ? "border-neon-400/40 bg-neon-400/10 text-neon-200" : "border-white/10 bg-white/[0.04] text-white/80 hover:bg-white/10"
                  }`}
                >
                  <Icon name={n.icon} className="h-[18px] w-[18px] shrink-0" />
                  <FxText fx="nav.mobile" label="Navigation: phone tab bar and menu">{n.label}</FxText>
                </Link>
              ))}
            </nav>
            {canSignOut && (
              <button onClick={signOut} className="btn-ghost mt-3 w-full gap-2">
                <Icon name="signout" className="h-[18px] w-[18px]" />
                Sign out
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
