/** Tiny dependency-free charts. SVG for the shapes, HTML for dots and labels so nothing is stretched. */
import { useId, type ReactNode } from "react";
import { fmtDay, fmtNum } from "@/lib/format";

type Point = { label: string; value: number };

/**
 * A responsive line chart that fills its container. The line is stretched with a non-scaling stroke while dots and axis labels
 * are plain HTML, so a wide card never squashes the circles or fuzzes the text. `target` draws a dashed goal line and is part
 * of the vertical range, so progress toward it is visible.
 */
export function LineChart({
  points,
  unit,
  target,
  targetLabel,
  height = 150,
  decimals = 1,
  compact = false,
  color = "#c6f432",
}: {
  points: Point[];
  unit: string;
  target?: number | null;
  targetLabel?: string;
  height?: number;
  decimals?: number;
  /** No axis labels: for small multiples. */
  compact?: boolean;
  color?: string;
}) {
  const gid = `lc${useId().replace(/:/g, "")}`;
  if (points.length < 2) {
    return <p className="text-xs text-white/65">Log at least two entries to see a trend.</p>;
  }
  const values = points.map((p) => p.value);
  const lo = Math.min(...values, ...(target != null ? [target] : []));
  const hi = Math.max(...values, ...(target != null ? [target] : []));
  const padV = (hi - lo || 1) * 0.12;
  const min = lo - padV;
  const max = hi + padV;
  const span = max - min;
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const y = (v: number) => 100 - ((v - min) / span) * 100;
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(2)},${y(p.value).toFixed(2)}`).join(" ");
  const area = `${line} L100,100 L0,100 Z`;
  const showDots = points.length <= 16;
  const last = points[points.length - 1];
  const first = points[0];
  const fmt = (v: number) => fmtNum(v, decimals);

  return (
    <figure className="min-w-0">
      <div className="flex gap-2" style={{ height }}>
        {!compact && (
          <div className="num flex w-9 shrink-0 flex-col justify-between py-0.5 text-right text-[10px] text-white/60" aria-hidden="true">
            <span>{fmt(hi)}</span>
            <span>{fmt(lo)}</span>
          </div>
        )}
        <div
          className="relative min-w-0 flex-1"
          role="img"
          aria-label={`Trend from ${fmt(first.value)} to ${fmt(last.value)} ${unit}, ${fmtDay(first.label)} to ${fmtDay(last.label)}`}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            <defs>
              <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.35" />
                <stop offset="100%" stopColor={color} stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 50, 100].map((g) => (
              <line key={g} x1="0" x2="100" y1={g} y2={g} stroke="rgba(255,255,255,0.08)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {target != null && (
              <line x1="0" x2="100" y1={y(target)} y2={y(target)} stroke="#34d399" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            )}
            <path d={area} fill={`url(#${gid})`} />
            <path d={line} fill="none" stroke={color} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {(showDots ? points : [last]).map((p) => {
            const i = points.indexOf(p);
            const isLast = i === points.length - 1;
            return (
              <span
                key={p.label}
                title={`${fmtDay(p.label, true)}: ${fmt(p.value)} ${unit}`}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${isLast ? "h-3 w-3 border-2 border-[#0c0c14] bg-neon-300 shadow-neon" : "h-2 w-2 bg-neon-300/80"}`}
                style={{ left: `${x(i)}%`, top: `${y(p.value)}%` }}
              />
            );
          })}
          {target != null && targetLabel && (
            <span className="absolute right-0 -translate-y-full rounded bg-emerald-500/15 px-1.5 text-[10px] font-medium text-emerald-300" style={{ top: `${y(target)}%` }}>
              {targetLabel}
            </span>
          )}
        </div>
      </div>
      {!compact && (
        <figcaption className={`mt-1.5 flex justify-between text-[11px] text-white/65 pl-11`}>
          <span>{fmtDay(first.label)}</span>
          <span>{fmtDay(last.label)}</span>
        </figcaption>
      )}
    </figure>
  );
}

/** A circular completion meter with a centred label. */
export function Ring({ value, size = 88, stroke = 9, color = "#c6f432", children, label }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode; label: string }) {
  const v = Math.min(1, Math.max(0, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${Math.round(v * 100)}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - v)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">{children}</div>
    </div>
  );
}

export function MacroBar({ label, grams, color, share }: { label: string; grams: number; color: string; share?: number }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-white/70">{label}</span>
        <span className="num text-sm font-semibold">{grams.toLocaleString(undefined, { maximumFractionDigits: 1 })} g</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.round(Math.min(1, Math.max(0, share ?? 0)) * 100)}%` }} />
      </div>
      {share != null && <p className="mt-0.5 text-[11px] text-white/60">{Math.round(share * 100)}% of calories</p>}
    </div>
  );
}

/** A small labelled bar chart with a text summary for screen readers. */
export function BarChart({
  title,
  unit,
  points,
  color,
  goal,
  height = 80,
}: {
  title: string;
  unit: string;
  points: Point[];
  color: string;
  /** Draws a goal marker. */
  goal?: number;
  height?: number;
}) {
  const max = Math.max(1, goal ?? 0, ...points.map((p) => p.value));
  const total = points.reduce((a, p) => a + p.value, 0);
  const logged = points.filter((p) => p.value > 0).length;
  const avg = logged ? Math.round(total / logged) : 0;
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/65">{title}</figcaption>
      <div className="relative">
        <div className="flex items-end gap-px" style={{ height }} role="img" aria-label={`${title}: ${total.toLocaleString()} ${unit} in total over ${points.length} days`}>
          {points.map((p) => (
            <div
              key={p.label}
              className={`flex-1 rounded-t-sm ${p.value > 0 ? color : "bg-white/5"}`}
              style={{ height: `${Math.max(p.value > 0 ? 6 : 3, (p.value / max) * 100)}%` }}
              title={`${fmtDay(p.label, true)}: ${p.value.toLocaleString()} ${unit}`}
            />
          ))}
        </div>
        {goal != null && <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-emerald-400/70" style={{ bottom: `${(goal / max) * 100}%` }} />}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-white/60">
        <span>{points.length ? fmtDay(points[0].label) : ""}</span>
        <span>{points.length ? fmtDay(points[points.length - 1].label) : ""}</span>
      </div>
      <p className="num mt-1 text-xs text-white/70">
        {total > 0 ? (
          <>
            <strong className="font-semibold text-white">{total.toLocaleString()}</strong> {unit} in {points.length} days
            <span className="text-white/60"> · avg {avg.toLocaleString()}/day logged</span>
          </>
        ) : (
          "Nothing logged in this range"
        )}
      </p>
    </figure>
  );
}
