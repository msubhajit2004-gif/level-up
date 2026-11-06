"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type LevelMode = "up" | "down";

const OVERRIDE_KEY = "levelup.level.override";
const AUTO_KEY = "levelup.level.auto";

interface Ctx {
  /** What is on screen right now: the manual choice if there is one, otherwise what the penalty engine says. */
  mode: LevelMode;
  override: LevelMode | null;
  auto: LevelMode;
  setOverride: (m: LevelMode | null) => void;
  setAuto: (m: LevelMode) => void;
}

const LevelCtx = createContext<Ctx>({ mode: "up", override: null, auto: "up", setOverride: () => {}, setAuto: () => {} });

function read(key: string): LevelMode | null {
  try {
    const v = window.localStorage.getItem(key);
    return v === "up" || v === "down" ? v : null;
  } catch {
    return null;
  }
}
function write(key: string, v: LevelMode | null) {
  try {
    if (v) window.localStorage.setItem(key, v);
    else window.localStorage.removeItem(key);
  } catch {
    /* storage blocked: the choice just won't persist */
  }
}

/**
 * Level Up / Level Down. Precedence: a manual choice (the arrow switch) beats the penalty engine's verdict, and the switch can
 * be put back on "auto". Both are remembered in this browser only. An inline script in the layout applies the stored mode
 * before first paint, so a reload does not flash the wrong palette.
 */
export function LevelModeProvider({ children }: { children: ReactNode }) {
  const [override, setOverrideState] = useState<LevelMode | null>(null);
  const [auto, setAutoState] = useState<LevelMode>("up");

  useEffect(() => {
    setOverrideState(read(OVERRIDE_KEY));
    setAutoState(read(AUTO_KEY) ?? "up");
  }, []);

  const mode = override ?? auto;
  useEffect(() => {
    document.documentElement.dataset.level = mode;
  }, [mode]);

  const setOverride = useCallback((m: LevelMode | null) => {
    setOverrideState(m);
    write(OVERRIDE_KEY, m);
  }, []);
  const setAuto = useCallback((m: LevelMode) => {
    setAutoState(m);
    write(AUTO_KEY, m);
  }, []);

  const value = useMemo(() => ({ mode, override, auto, setOverride, setAuto }), [mode, override, auto, setOverride, setAuto]);
  return <LevelCtx.Provider value={value}>{children}</LevelCtx.Provider>;
}

export const useLevelMode = () => useContext(LevelCtx);

/** Runs before React hydrates (see layout.tsx). Kept as a string so it can be inlined in <head>. */
export const LEVEL_BOOT_SCRIPT = `try{var o=localStorage.getItem("${OVERRIDE_KEY}"),a=localStorage.getItem("${AUTO_KEY}"),m=o||a;document.documentElement.dataset.level=m==="down"?"down":"up"}catch(e){document.documentElement.dataset.level="up"}`;

/** Up and down arrow buttons: look at either version. "Auto" hands control back to the penalty engine. */
export function LevelSwitch({ className = "" }: { className?: string }) {
  const { mode, override, auto, setOverride } = useLevelMode();
  const btn = (m: LevelMode, label: string, d: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      aria-label={label}
      title={label}
      onClick={() => setOverride(m)}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${mode === m ? "bg-neon-400 text-on-neon" : "text-white/60 hover:bg-white/10 hover:text-white"}`}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
        <path d={d} />
      </svg>
    </button>
  );
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <div role="group" aria-label="Level mode" className="flex rounded-lg border border-white/10 bg-[#0f0f10] p-0.5">
        {btn("up", "Show Level Up", "M12 19V5M5 12l7-7 7 7")}
        {btn("down", "Show Level Down", "M12 5v14M19 12l-7 7-7-7")}
      </div>
      {override && (
        <button type="button" onClick={() => setOverride(null)} className="btn-text" title={`Follow the penalty engine (now: Level ${auto === "down" ? "Down" : "Up"})`}>
          Auto
        </button>
      )}
    </div>
  );
}
