"use client";

import { useState, useSyncExternalStore } from "react";
import { getSeen, subscribeSeen } from "@/components/FxText";
import { EMPTY_FX, FX_KNOWN_TARGETS, readFxMap, resetFx, setFx, subscribeFx, type FxAnimation, type FxSettings } from "@/lib/textFx";

const NO_SEEN: [string, string][] = [];

/**
 * Settings > Text effects. Pick ONE text element, then style only that element. Every change is saved under that element's id
 * and written onto that element alone (see lib/textFx.ts), so nothing else on the site changes.
 */
export function TextEffectsEditor() {
  const map = useSyncExternalStore(subscribeFx, readFxMap, () => EMPTY_FX);
  const seen = useSyncExternalStore(subscribeSeen, getSeen, () => NO_SEEN);
  const targets = [...FX_KNOWN_TARGETS];
  for (const [id, label] of seen) if (!targets.some((t) => t.id === id)) targets.push({ id, label });
  // Elements that already have saved effects stay listed even when they are not on the current page.
  for (const id of Object.keys(map)) if (!targets.some((t) => t.id === id)) targets.push({ id, label: id });

  const [target, setTarget] = useState(FX_KNOWN_TARGETS[0].id);
  const s: FxSettings = map[target] ?? {};
  const update = (patch: Partial<FxSettings>) => setFx(target, { ...s, ...patch });
  const styled = Object.keys(map).length;

  return (
    <div className="space-y-4">
      <p id="fx-help" className="text-xs text-white/65">
        Style one text element at a time. Whatever you change here applies to the element you pick and to nothing else. Elements you
        have not styled stay exactly as designed.
      </p>

      <div>
        <label className="label" htmlFor="fx-target">Text element</label>
        <select id="fx-target" className="input mt-1" value={target} onChange={(e) => setTarget(e.target.value)} aria-describedby="fx-help">
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}{map[t.id] ? " (styled)" : ""}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="space-y-4" aria-label={`Effects for ${targets.find((t) => t.id === target)?.label ?? target}`}>
        {/* Glow */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={!!s.glow} onChange={(e) => update({ glow: e.target.checked ? { color: "#c6f432", size: 14 } : undefined })} />
            Neon glow
          </label>
          {s.glow && (
            <div className="flex flex-wrap items-center gap-3 pl-6 text-xs text-white/75">
              <label className="flex items-center gap-2">Colour
                <input type="color" aria-label="Glow colour" value={s.glow.color} onChange={(e) => update({ glow: { ...s.glow!, color: e.target.value } })} />
              </label>
              <label className="flex items-center gap-2">Strength
                <input type="range" aria-label="Glow strength" min={2} max={48} value={s.glow.size} onChange={(e) => update({ glow: { ...s.glow!, size: Number(e.target.value) } })} />
              </label>
            </div>
          )}
        </div>

        {/* Gradient */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={!!s.gradient} onChange={(e) => update({ gradient: e.target.checked ? { from: "#c6f432", to: "#a855f7", angle: 90 } : undefined, animation: e.target.checked ? s.animation : s.animation === "shimmer" ? undefined : s.animation })} />
            Gradient
          </label>
          {s.gradient && (
            <div className="flex flex-wrap items-center gap-3 pl-6 text-xs text-white/75">
              <label className="flex items-center gap-2">From
                <input type="color" aria-label="Gradient start colour" value={s.gradient.from} onChange={(e) => update({ gradient: { ...s.gradient!, from: e.target.value } })} />
              </label>
              <label className="flex items-center gap-2">To
                <input type="color" aria-label="Gradient end colour" value={s.gradient.to} onChange={(e) => update({ gradient: { ...s.gradient!, to: e.target.value } })} />
              </label>
              <label className="flex items-center gap-2">Angle
                <input type="range" aria-label="Gradient angle" min={0} max={360} value={s.gradient.angle} onChange={(e) => update({ gradient: { ...s.gradient!, angle: Number(e.target.value) } })} />
              </label>
            </div>
          )}
        </div>

        {/* Animation */}
        <div>
          <label className="label" htmlFor="fx-anim">Animation</label>
          <select id="fx-anim" className="input mt-1" value={s.animation ?? ""} onChange={(e) => update({ animation: (e.target.value || undefined) as FxAnimation | undefined })}>
            <option value="">None</option>
            <option value="pulse">Pulse</option>
            <option value="shimmer" disabled={!s.gradient}>Shimmer (needs a gradient)</option>
          </select>
        </div>

        {/* Typography */}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="label">Size (rem)
            <input className="input mt-1" type="number" min={0.5} max={6} step={0.125} placeholder="default" value={s.size ?? ""} onChange={(e) => update({ size: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
          <label className="label">Weight
            <select className="input mt-1" value={s.weight ?? ""} onChange={(e) => update({ weight: e.target.value === "" ? undefined : Number(e.target.value) })}>
              <option value="">Default</option>
              {[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
          </label>
          <label className="label">Letter spacing (em)
            <input className="input mt-1" type="number" min={-0.1} max={0.5} step={0.01} placeholder="default" value={s.spacing ?? ""} onChange={(e) => update({ spacing: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
        </div>

      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" disabled={!map[target]} onClick={() => resetFx(target)}>Reset this element</button>
        <button type="button" className="btn-ghost" disabled={!styled} onClick={() => Object.keys(map).forEach((id) => resetFx(id))}>Reset all ({styled})</button>
      </div>
    </div>
  );
}
