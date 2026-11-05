import Link from "next/link";
import type { ReactNode } from "react";
import { FxText } from "@/components/FxText";
import { fxSlug } from "@/lib/textFx";

/** The one card used on every page. Kept as <section> + <h2> so it is a labelled landmark region for screen readers. */
export function Card({ title, children, className = "", action }: { title: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={`glass animate-fade-up min-w-0 p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex min-h-6 items-center justify-between gap-3">
        <FxText as="h2" fx={`card.${fxSlug(title)}`} label={`Card heading: ${title}`} perPage className="text-[11px] font-semibold uppercase tracking-wider text-white/65">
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
    <Link href={href} className="link -m-1 p-1 text-xs font-medium">
      {children}
    </Link>
  );
}

/** A glossy capsule bar: lime by default (the primary accent); other tones for body (sky), steps (emerald) and warnings (amber). */
export function ProgressBar({ value, tone = "neon", label, size = "md" }: { value: number; tone?: "neon" | "brand" | "sky" | "emerald" | "amber"; label?: string; size?: "md" | "lg" }) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100);
  const fill = {
    neon: "from-neon-600 via-neon-400 to-neon-300 shadow-[0_0_14px_rgba(198,244,50,0.45)]",
    brand: "from-brand-600 to-brand-300",
    sky: "from-sky-600 to-sky-300",
    emerald: "from-emerald-600 to-emerald-300",
    amber: "from-amber-600 to-amber-300",
  }[tone];
  return (
    <div
      className={`w-full overflow-hidden rounded-full bg-black/40 shadow-[inset_0_1px_2px_rgba(0,0,0,0.5)] ring-1 ring-white/10 ${size === "lg" ? "h-4" : "h-2.5"}`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`relative h-full rounded-full bg-gradient-to-r ${fill} transition-all duration-500 before:absolute before:inset-x-1.5 before:top-[2px] before:h-[34%] before:rounded-full before:bg-white/35 `}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-white/65">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** A big number with its unit and a caption: the standard way to show a single figure. */
export function Stat({ value, unit, caption, tone = "default" }: { value: ReactNode; unit?: string; caption?: ReactNode; tone?: "default" | "brand" | "sky" }) {
  const color = tone === "brand" ? "text-brand-300" : tone === "sky" ? "text-sky-300" : "text-white";
  return (
    <div className="min-w-0">
      <p className={`num text-3xl font-bold leading-tight ${color}`}>
        {value}
        {unit && <span className="ml-1 text-base font-medium text-white/65">{unit}</span>}
      </p>
      {caption && <p className="mt-0.5 text-xs text-white/65">{caption}</p>}
    </div>
  );
}

/** A small label + value tile used for secondary figures inside a card. */
export function MiniStat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2">
      <p className="truncate text-[11px] font-medium uppercase tracking-wider text-white/60">{label}</p>
      <p className="num mt-0.5 text-lg font-semibold leading-tight">{value}</p>
      {hint && <p className="truncate text-[11px] text-white/60">{hint}</p>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-center text-sm text-white/65">{children}</p>;
}
