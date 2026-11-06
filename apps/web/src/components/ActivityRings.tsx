"use client";

/**
 * Concentric progress rings, adapted from the "Apple Activity Card" by @kokonutui (MIT, https://kokonutui.com).
 * Changes for LEVEL UP: flat colours instead of gradients, sentence-case labels, a legend that copes with a missing goal,
 * and no heading of its own (the surrounding Card provides it).
 */

import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

export interface RingData {
  label: string;
  color: string;
  size: number;
  /** Can go past `target`: the ring keeps going for another lap. */
  current: number;
  /** 0 or less means no goal is set: the ring stays empty. */
  target: number;
  unit: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const STROKE = 14;
const STAGGER = 0.18;
const DRAW_S = 1.2;
const OVER_S = 0.6;
const MAX_LAPS = 3;

const ratioOf = (d: RingData) => (d.target > 0 ? Math.min(Math.max(d.current / d.target, 0), MAX_LAPS) : 0);
const drawSeconds = (ratio: number) => DRAW_S + OVER_S * Math.min(Math.max(ratio - 1, 0), 1);
const fmt = (n: number) => Math.round(n).toLocaleString();

interface RingNodes {
  base: SVGCircleElement | null;
  lap: SVGCircleElement | null;
  cap: SVGGElement | null;
  pulse: SVGCircleElement | null;
  count: HTMLSpanElement | null;
}

/** Writes one frame of a ring's draw straight to the DOM. `p` is progress in laps (1 = goal). */
function paintRing(nodes: RingNodes, data: Pick<RingData, "size" | "current">, p: number, ratio: number) {
  const radius = (data.size - STROKE) / 2;
  const circumference = radius * 2 * Math.PI;
  nodes.base?.setAttribute("stroke-dashoffset", `${(1 - Math.min(p, 1)) * circumference}`);
  const over = p > 1;
  const rest = over ? p - Math.floor(p) || 1 : 0;
  if (nodes.lap) {
    nodes.lap.setAttribute("stroke-dashoffset", `${(1 - rest) * circumference}`);
    nodes.lap.style.opacity = over ? "1" : "0";
  }
  if (nodes.cap) {
    nodes.cap.style.transform = `rotate(${rest * 360}deg)`;
    nodes.cap.style.opacity = over ? "1" : "0";
  }
  if (nodes.count) {
    nodes.count.textContent = p >= ratio ? fmt(data.current) : fmt((p / ratio) * data.current);
  }
}

function Ring({
  data,
  index,
  inView,
  reduceMotion,
  dimmed,
  onActive,
  countRef,
}: {
  data: RingData;
  index: number;
  inView: boolean;
  reduceMotion: boolean;
  dimmed: boolean;
  onActive: (active: boolean) => void;
  countRef: { current: HTMLSpanElement | null };
}) {
  const radius = (data.size - STROKE) / 2;
  const circumference = radius * 2 * Math.PI;
  const center = data.size / 2;
  const ratio = ratioOf(data);
  const label = data.target > 0 ? `${data.label}: ${fmt(data.current)} of ${fmt(data.target)} ${data.unit}, ${Math.round(ratio * 100)}%` : `${data.label}: ${fmt(data.current)} ${data.unit}, no goal set`;

  const shadowId = useId();
  const nodes = useRef<RingNodes>({ base: null, lap: null, cap: null, pulse: null, count: null });
  // Where the ring last stood, so a new value carries on from there instead of redrawing from empty.
  const shown = useRef<number | null>(null);
  const { size, current } = data;

  useEffect(() => {
    if (!inView) return;
    const ringNodes = { ...nodes.current, count: countRef.current };
    const ring = { size, current };
    if (reduceMotion || ratio === 0) {
      paintRing(ringNodes, ring, ratio, ratio);
      shown.current = ratio;
      return;
    }
    const from = shown.current;
    if (from === null) paintRing(ringNodes, ring, 0, ratio);
    let pulsed = (from ?? 0) >= 1;
    const controls = animate(from ?? 0, ratio, {
      duration: drawSeconds(ratio),
      delay: from === null ? index * STAGGER : 0,
      ease: EASE_OUT,
      onUpdate: (p) => {
        shown.current = p;
        paintRing(ringNodes, ring, p, ratio);
        if (!pulsed && p >= 1) {
          pulsed = true;
          ringNodes.pulse?.animate([{ transform: "scale(1)", opacity: 0.6 }, { transform: "scale(2.4)", opacity: 0 }], { duration: 560, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
        }
      },
    });
    return () => controls.stop();
  }, [inView, reduceMotion, size, current, ratio, index, countRef]);

  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <svg
        aria-label={label}
        className={cn("-rotate-90 overflow-visible rounded-full outline-none transition-opacity duration-200 ease-out focus-visible:ring-2 focus-visible:ring-white/60", dimmed && "opacity-25")}
        height={data.size}
        onBlur={() => onActive(false)}
        onFocus={() => onActive(true)}
        role="img"
        style={{ "--ring": data.color } as CSSProperties}
        tabIndex={0}
        viewBox={`0 0 ${data.size} ${data.size}`}
        width={data.size}
      >
        <title>{label}</title>
        <defs>
          {/* A soft neutral shadow lets the second lap read as lying on top of the first. */}
          <filter height="300%" id={shadowId} width="300%" x="-100%" y="-100%">
            <feDropShadow dx="0" dy="-2" floodColor="#000" floodOpacity="0.5" stdDeviation="2" />
          </filter>
        </defs>
        {/* The track is the hover target, so each ring only reacts over its own band. */}
        <circle
          cx={center}
          cy={center}
          fill="none"
          onPointerEnter={(e) => e.pointerType === "mouse" && onActive(true)}
          onPointerLeave={() => onActive(false)}
          pointerEvents="stroke"
          r={radius}
          stroke="#232325"
          strokeWidth={STROKE}
        />
        <circle cx={center} cy={center} fill="none" pointerEvents="none" r={radius} ref={(n) => { nodes.current.base = n; }} stroke="var(--ring)" strokeDasharray={circumference} strokeDashoffset={circumference} strokeLinecap="round" strokeWidth={STROKE} />
        <circle cx={center} cy={center} fill="none" pointerEvents="none" r={radius} ref={(n) => { nodes.current.lap = n; }} strokeDasharray={circumference} strokeDashoffset={circumference} strokeLinecap="round" strokeWidth={STROKE} style={{ opacity: 0, stroke: "var(--ring)" }} />
        <g pointerEvents="none" ref={(n) => { nodes.current.cap = n; }} style={{ opacity: 0, transformBox: "view-box", transformOrigin: "center" }}>
          <circle cx={center + radius} cy={center} filter={`url(#${shadowId})`} r={STROKE / 2} style={{ fill: "var(--ring)" }} />
        </g>
        <circle cx={center + radius} cy={center} fill="none" pointerEvents="none" r={STROKE / 2} ref={(n) => { nodes.current.pulse = n; }} strokeWidth={2} style={{ opacity: 0, stroke: "var(--ring)", transformBox: "fill-box", transformOrigin: "center" }} />
      </svg>
    </div>
  );
}

/** Rings, outermost first, with a legend. Rings count up when they scroll into view; reduced motion skips the draw. */
export function ActivityRings({ rings, footer }: { rings: RingData[]; footer?: (index: number) => React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-40px" });
  const reduceMotion = useReducedMotion() ?? false;
  const [active, setActive] = useState<number | null>(null);
  const countRefs = useRef<{ current: HTMLSpanElement | null }[]>([]);
  countRefs.current = rings.map((_, i) => countRefs.current[i] ?? { current: null });
  const box = rings.length ? Math.max(...rings.map((r) => r.size)) : 0;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-center sm:gap-10" ref={ref}>
      <div className="relative shrink-0" style={{ width: box, height: box }}>
        {rings.map((r, i) => (
          <Ring
            countRef={countRefs.current[i]}
            data={r}
            dimmed={active !== null && active !== i}
            index={i}
            inView={inView}
            key={r.label}
            onActive={(on) => setActive((prev) => (on ? i : prev === i ? null : prev))}
            reduceMotion={reduceMotion}
          />
        ))}
      </div>
      <ul className="flex w-full max-w-xs flex-col gap-4 sm:w-auto">
        {rings.map((r, i) => (
          <li
            className={cn("transition-opacity duration-200 ease-out", active !== null && active !== i && "opacity-40")}
            key={r.label}
            onPointerEnter={(e) => e.pointerType === "mouse" && setActive(i)}
            onPointerLeave={() => setActive(null)}
          >
            <span className="flex items-center gap-2 text-sm text-white/70">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: r.color }} />
              {r.label}
            </span>
            <span className="sr-only">{r.target > 0 ? `${fmt(r.current)} of ${fmt(r.target)} ${r.unit}` : `${fmt(r.current)} ${r.unit}, no goal set`}</span>
            <span aria-hidden="true" className="num text-2xl font-semibold text-white">
              <span ref={(n) => { const slot = countRefs.current[i]; if (slot) slot.current = n; }}>{fmt(r.current)}</span>
              {r.target > 0 && <span className="text-white/60">/{fmt(r.target)}</span>}
              <span className="ml-1 text-sm font-normal text-white/60">{r.unit}</span>
            </span>
            {footer?.(i)}
          </li>
        ))}
      </ul>
    </div>
  );
}
