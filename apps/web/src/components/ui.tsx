import Link from "next/link";
import type { ReactNode } from "react";
import { FxText } from "@/components/FxText";
import { fxSlug } from "@/lib/textFx";

/** The one card used on every page. Kept as <section> + <h2> so it is a labelled landmark region for screen readers. */
export function Card({ title, children, className = "", action }: { title: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={`glass animate-fade-up min-w-0 pb-1 pt-4 sm:pt-5 ${className}`}>
      <div className="mb-3 flex min-h-6 items-center justify-between gap-3">
        <FxText as="h2" fx={`card.${fxSlug(title)}`} label={`Card heading: ${title}`} perPage className="text-xs font-medium text-ink-2">
          {title}
        </FxText>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A "Manage / Open" style link shown in a card's header. */
export function CardLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="link -my-2 inline-flex min-h-9 items-center px-1 text-xs font-medium">
      {children}
    </Link>
  );
}

/**
 * The progress bar: square lit segments like a scoreboard, one cell per 5%. The accent carries the fill; the other tones
 * keep their old names but resolve to the same accent, except "amber" which stays a quiet warning hue.
 */
export function ProgressBar({ value, tone = "neon", label, size = "md" }: { value: number; tone?: "neon" | "brand" | "sky" | "emerald" | "amber"; label?: string; size?: "md" | "lg" }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const fill = tone === "amber" ? "bg-amber-400" : "bg-neon-400";
  return (
    <div
      className={`segments relative w-full overflow-hidden bg-[#2a2d2e] ${size === "lg" ? "h-3" : "h-2"}`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={`h-full ${fill} transition-[width] duration-300 ease-out`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h1 className="display text-4xl sm:text-5xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink-2">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** A big number with its unit and a caption: the standard way to show a single figure. */
export function Stat({ value, unit, caption, tone = "default" }: { value: ReactNode; unit?: string; caption?: ReactNode; tone?: "default" | "brand" | "sky" }) {
  // The accent marks the one figure that matters; every other tone reads as primary text.
  const color = tone === "brand" ? "text-neon-400" : "text-ink";
  return (
    <div className="min-w-0">
      <p className={`num text-3xl font-medium leading-none tracking-[-0.02em] ${color}`}>
        {value}
        {unit && <span className="meta ml-1.5 tracking-normal text-ink-2">{unit}</span>}
      </p>
      {caption && <p className="mt-2 text-xs text-ink-2">{caption}</p>}
    </div>
  );
}

/** A small label + value tile used for secondary figures inside a card. */
export function MiniStat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-white/[0.08] bg-[#0b0c0d] px-3 py-2.5">
      <p className="text-xs text-ink-3">{label}</p>
      <p className="num mt-1 text-lg font-medium leading-tight">{value}</p>
      {hint && <p className="mt-0.5 text-xs leading-snug text-ink-3">{hint}</p>}
    </div>
  );
}

/** Empty state: one plain sentence and, when the page has one, a single primary action. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center">
      <p className="text-sm text-ink-2">{children}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}
