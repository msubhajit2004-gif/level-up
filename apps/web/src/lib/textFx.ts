/**
 * Per-element text effects.
 *
 * Every styled text element has its OWN id (for example "dashboard.lifeLevel") and its own settings stored under that id.
 * Nothing is shared by class name: an element gets its look from `data-fx-*` attributes and CSS variables written onto that
 * one element, and the CSS in globals.css only matches those attributes. Changing one id can therefore never touch another.
 *
 * Default = no settings = the element looks exactly as designed. Effects only exist once somebody turns them on.
 */
import type { CSSProperties } from "react";

export const FX_KEY = "levelup-text-fx";
export const FX_EVENT = "levelup:text-fx";

export type FxAnimation = "pulse" | "shimmer";

export interface FxSettings {
  /** A neon glow behind the letters. `size` is the blur radius in px. */
  glow?: { color: string; size: number };
  /** A colour gradient painted through the letters. */
  gradient?: { from: string; to: string; angle: number };
  /** pulse = the element breathes; shimmer = the gradient slides (needs a gradient). */
  animation?: FxAnimation;
  /** Typography overrides. Unset = the design's own value. size is in rem, spacing in em. */
  size?: number;
  weight?: number;
  spacing?: number;
}

export type FxMap = Record<string, FxSettings>;

/** Targets that always appear in Settings. Other elements (like each card heading) join the list once they have been shown. */
export const FX_KNOWN_TARGETS: { id: string; label: string }[] = [
  { id: "dashboard.headline", label: "Dashboard headline" },
  { id: "dashboard.lifeLevel", label: "Life level label" },
  { id: "habits.noGoonCounter", label: "NO GOON streak counter" },
  { id: "nav.sidebar", label: "Navigation: sidebar links" },
  { id: "nav.mobile", label: "Navigation: phone tab bar and menu" },
];

// ---------------------------------------------------------------- validation (storage is untrusted: it ends up in CSS)

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined;

export function sanitizeFx(input: unknown): FxSettings {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: FxSettings = {};
  const g = o.glow as Record<string, unknown> | undefined;
  if (g && typeof g.color === "string" && HEX.test(g.color)) out.glow = { color: g.color, size: num(g.size, 2, 48) ?? 14 };
  const gr = o.gradient as Record<string, unknown> | undefined;
  if (gr && typeof gr.from === "string" && typeof gr.to === "string" && HEX.test(gr.from) && HEX.test(gr.to)) {
    out.gradient = { from: gr.from, to: gr.to, angle: num(gr.angle, 0, 360) ?? 90 };
  }
  if (o.animation === "pulse" || o.animation === "shimmer") out.animation = o.animation;
  const size = num(o.size, 0.5, 6);
  if (size !== undefined) out.size = size;
  const weight = num(o.weight, 100, 900);
  if (weight !== undefined) out.weight = Math.round(weight / 100) * 100;
  const spacing = num(o.spacing, -0.1, 0.5);
  if (spacing !== undefined) out.spacing = spacing;
  return out;
}

// ---------------------------------------------------------------- the store (localStorage + a change event)

export const EMPTY_FX: FxMap = Object.freeze({}) as FxMap;
let cachedRaw: string | null = null;
let cached: FxMap = EMPTY_FX;

function readRaw(): string {
  try {
    return window.localStorage.getItem(FX_KEY) ?? "";
  } catch {
    return "";
  }
}

/** The whole map. The same object is returned until the stored text changes, which useSyncExternalStore requires. */
export function readFxMap(): FxMap {
  if (typeof window === "undefined") return EMPTY_FX;
  const raw = readRaw();
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    const map: FxMap = {};
    if (parsed && typeof parsed === "object") {
      for (const [id, v] of Object.entries(parsed as Record<string, unknown>)) {
        const s = sanitizeFx(v);
        if (Object.keys(s).length) map[id] = s;
      }
    }
    cached = Object.keys(map).length ? map : EMPTY_FX;
  } catch {
    cached = EMPTY_FX;
  }
  return cached;
}

function writeFxMap(map: FxMap): void {
  try {
    if (Object.keys(map).length) window.localStorage.setItem(FX_KEY, JSON.stringify(map));
    else window.localStorage.removeItem(FX_KEY);
  } catch {
    // Storage unavailable: the change still applies for this visit through the in-memory copy below.
    cachedRaw = null;
    cached = map;
  }
  window.dispatchEvent(new Event(FX_EVENT));
}

/** Replace ONE element's settings. Every other id in the map is copied through untouched. */
export function setFx(id: string, next: FxSettings): void {
  const clean = sanitizeFx(next);
  const map: FxMap = { ...readFxMap() };
  if (Object.keys(clean).length) map[id] = clean;
  else delete map[id];
  writeFxMap(map);
}

export function resetFx(id: string): void {
  setFx(id, {});
}

export function subscribeFx(onChange: () => void): () => void {
  window.addEventListener(FX_EVENT, onChange);
  window.addEventListener("storage", onChange); // another tab changed it
  return () => {
    window.removeEventListener(FX_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

// ---------------------------------------------------------------- settings -> attributes on the one element

export interface FxAttrs {
  attrs: Record<string, string>;
  style: CSSProperties;
}

/** What to put on the element itself. Empty when the element has no effects, so ordinary text is left completely alone. */
export function fxAttrs(s: FxSettings | undefined): FxAttrs {
  const attrs: Record<string, string> = {};
  const vars: Record<string, string | number> = {};
  if (!s) return { attrs, style: {} };
  if (s.glow) {
    attrs["data-fx-glow"] = "";
    vars["--fx-glow-color"] = s.glow.color;
    vars["--fx-glow-size"] = s.glow.size;
  }
  if (s.gradient) {
    attrs["data-fx-gradient"] = "";
    vars["--fx-grad-from"] = s.gradient.from;
    vars["--fx-grad-to"] = s.gradient.to;
    vars["--fx-grad-angle"] = `${s.gradient.angle}deg`;
  }
  if (s.animation === "pulse" || (s.animation === "shimmer" && s.gradient)) attrs["data-fx-anim"] = s.animation;
  if (s.size !== undefined) {
    attrs["data-fx-size"] = "";
    vars["--fx-size"] = `${s.size}rem`;
  }
  if (s.weight !== undefined) {
    attrs["data-fx-weight"] = "";
    vars["--fx-weight"] = s.weight;
  }
  if (s.spacing !== undefined) {
    attrs["data-fx-spacing"] = "";
    vars["--fx-spacing"] = `${s.spacing}em`;
  }
  return { attrs, style: vars as CSSProperties };
}

/** A stable, URL-safe id fragment from a visible title ("Today's habits" -> "todays-habits"). */
export const fxSlug = (text: string) =>
  text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "text";
