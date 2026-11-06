"use client";

/**
 * Particle Button, adapted for LEVEL UP from the MIT-licensed kokonutui component by @dorianbaffier (https://kokonutui.com).
 *
 * A status button for async actions. Return a promise from `onClick` and the label crossfades to a spinner while it runs,
 * then to a drawn check with a burst of particles on success, or to an error with a shake on failure.
 *
 * Changes from the original, all for this app:
 *  - Looks come from the app's own `.btn` / `.btn-ghost` classes instead of shadcn variants, so the burst takes the real button
 *    colour (lime in Level Up, red in Level Down) when it is read at the moment of success.
 *  - `icon` variant: a round check for list rows (habits, self-care), whose idle content is whatever you pass as children.
 *  - A click is ignored while an action is already running, even within the same tick (the original relied on a state
 *    value that has not updated yet), so a double click or Enter-then-click can never submit twice.
 *  - Whether to burst is decided when the button is CLICKED (`particles`), not when the data later refreshes, so undoing
 *    something never celebrates.
 *  - `event.preventDefault()` inside `onClick` cancels the status change (used when validation fails: the form already shows
 *    its own message, so no success or error animation is wanted).
 *  - `animateWidth={false}` for full-width and flex buttons, whose width must not be set from the label.
 *  - Guards for environments without ResizeObserver (tests).
 */

import { AlertCircle } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useAnimationControls, useReducedMotion } from "motion/react";
import { type ComponentProps, type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export type ParticleButtonStatus = "idle" | "pending" | "success" | "error";

const VARIANTS = {
  primary: "btn [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 gap-2",
  ghost: "btn-ghost [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0 gap-2",
  icon: "inline-flex items-center justify-center rounded-full text-neon-400 [&_svg]:h-5 [&_svg]:w-5 [&_svg]:shrink-0",
} as const;

export interface ParticleButtonProps
  extends Omit<ComponentProps<"button">, "onClick" | "children" | "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"> {
  children?: ReactNode;
  /**
   * Return a promise to show the pending state until it settles. A rejected promise shows the error state. A plain click goes
   * straight to success. Call `event.preventDefault()` to cancel (nothing is shown).
   */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
  variant?: keyof typeof VARIANTS;
  /** How long (ms) the success state shows before going back to idle. */
  successDuration?: number;
  /** How long (ms) the error state shows. Longer than success, so it can be read. */
  errorDuration?: number;
  pendingLabel?: ReactNode;
  successLabel?: ReactNode;
  errorLabel?: ReactNode;
  /** Text read by screen readers for each state (the visible labels may be icon-only). */
  announce?: { pending: string; success: string; error: string };
  icon?: ReactNode;
  /** Burst particles on success. Read when the button is clicked. Reduced-motion users never get them. */
  particles?: boolean;
  /** Let the width follow the label. Turn off for full-width (`w-full`, `flex-1`) buttons and the icon variant. */
  animateWidth?: boolean;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const LABEL_TRANSITION = { duration: 0.2, ease: EASE_OUT };
const WIDTH_TRANSITION = { type: "spring", duration: 0.35, bounce: 0 } as const;
const SHAKE = { x: [0, -5, 5, -3, 3, 0] };
const ZERO_ALPHA = /(,|\/)\s*0\)$/;

// --- Particles -------------------------------------------------------------

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  w: number;
  h: number;
}

const PARTICLE_COUNT = 18;
const GRAVITY = 0.0016;
const DRAG = 0.0022;
const LIFETIME = 650;
const BLEED = 64;

function createParticles(originX: number, width: number): Particle[] {
  return Array.from({ length: PARTICLE_COUNT }, (_, i) => {
    const spread = (Math.random() - 0.5) * Math.min(width, 120);
    const x = Math.min(Math.max(originX + spread, 4), width - 4);
    const side = x < width / 2 ? -1 : 1;
    const speed = 0.18 + Math.random() * 0.22;
    const angle = -Math.PI / 2 + side * Math.random() * 0.9;
    const isChip = i % 3 === 0;
    return { x, y: 0, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, angle: Math.random() * Math.PI, spin: (Math.random() - 0.5) * 0.02, w: isChip ? 5 : 3, h: isChip ? 2 : 3 };
  });
}

/** Small chips of the button's own colour fly off its top edge on one canvas that unmounts when the burst is over. */
function Burst({ originX, color, onDone }: { originX: number; color: string; onDone: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const parent = canvas?.parentElement?.parentElement;
    if (!(canvas && ctx && parent)) {
      onDoneRef.current();
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    const width = parent.offsetWidth;
    const cssW = width + BLEED * 2;
    const cssH = parent.offsetHeight + BLEED * 2;
    canvas.width = cssW * dpr;
    canvas.height = cssH * dpr;
    ctx.scale(dpr, dpr);

    const particles = createParticles(originX, width);
    const start = performance.now();
    let last = start;
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(now - last, 32);
      last = now;
      const t = (now - start) / LIFETIME;
      ctx.clearRect(0, 0, cssW, cssH);
      if (t >= 1) {
        onDoneRef.current();
        return;
      }
      ctx.fillStyle = color;
      ctx.globalAlpha = 1 - t * t;
      for (const p of particles) {
        p.vx *= 1 - DRAG * dt;
        p.vy = p.vy * (1 - DRAG * dt) + GRAVITY * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.spin * dt;
        ctx.save();
        ctx.translate(p.x + BLEED, p.y + BLEED);
        ctx.rotate(p.angle);
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [originX, color]);

  return (
    <span aria-hidden="true" className="pointer-events-none absolute" style={{ top: -BLEED, left: -BLEED, width: `calc(100% + ${BLEED * 2}px)`, height: `calc(100% + ${BLEED * 2}px)` }}>
      <canvas className="block h-full w-full" ref={canvasRef} />
    </span>
  );
}

// --- Icons -----------------------------------------------------------------

function Spinner() {
  return (
    <svg aria-hidden="true" className="animate-spin [animation-duration:700ms]" fill="none" viewBox="0 0 16 16">
      <circle cx="8" cy="8" opacity="0.25" r="6" stroke="currentColor" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
    </svg>
  );
}

function Check() {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 16 16">
      <motion.path animate={{ pathLength: 1 }} d="M3.5 8.5 6.5 11.5 12.5 4.5" initial={{ pathLength: 0 }} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" transition={{ duration: 0.3, delay: 0.08, ease: EASE_OUT }} />
    </svg>
  );
}

// --- Button ----------------------------------------------------------------

/**
 * Chips take the button's own fill, read at the moment of success, so a primary button bursts in whichever accent is showing
 * (Level Up lime or Level Down red). Ghost buttons have a neutral grey fill that would look dull, so they burst in the live
 * accent read from the theme variable; fill-less buttons (the round check) use their text colour, which is the accent too.
 */
function burstColor(button: HTMLElement, variant: keyof typeof VARIANTS) {
  if (variant === "ghost") {
    const channels = getComputedStyle(document.documentElement).getPropertyValue("--neon-400").trim();
    if (channels) return `rgb(${channels})`;
  }
  const style = getComputedStyle(button);
  const fill = style.backgroundColor;
  const clear = fill === "transparent" || ZERO_ALPHA.test(fill);
  return clear ? style.color : fill;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return typeof value === "object" && value !== null && typeof (value as PromiseLike<unknown>).then === "function";
}

export default function ParticleButton({
  children,
  onClick,
  onSuccess,
  onError,
  variant = "primary",
  successDuration = 1600,
  errorDuration = 3200,
  pendingLabel = "Saving",
  successLabel = "Saved",
  errorLabel = "Try again",
  announce,
  icon,
  particles = true,
  animateWidth = true,
  className,
  disabled,
  ...props
}: ParticleButtonProps) {
  const [status, setStatus] = useState<ParticleButtonStatus>("idle");
  const [burst, setBurst] = useState<{ id: number; originX: number; color: string } | null>(null);
  const [width, setWidth] = useState<number | undefined>();

  const buttonRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLSpanElement>(null);
  const pressXRef = useRef<number | null>(null);
  const resetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runRef = useRef(0);
  const inFlightRef = useRef(false);
  const burstOnSuccessRef = useRef(particles);
  const mountedRef = useRef(true);
  const previousStatusRef = useRef(status);
  const shake = useAnimationControls();
  const shouldReduceMotion = useReducedMotion();
  const sizeWidth = animateWidth && variant !== "icon";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (resetRef.current) clearTimeout(resetRef.current);
    };
  }, []);

  // The width follows the entering label (measured on each change) so the button never jumps.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const content = contentRef.current;
    if (!(sizeWidth && button && content)) return;
    const measure = () => {
      const labels = content.querySelectorAll<HTMLElement>(`[data-label="${status}"]`);
      const label = labels.item(labels.length - 1);
      if (!label) return;
      const style = getComputedStyle(button);
      const chrome = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight) + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.borderRightWidth);
      setWidth(Math.ceil(label.scrollWidth + chrome));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [status, sizeWidth]);

  // Success fires the burst (once, only if this click asked for it) and error shakes.
  useEffect(() => {
    const previous = previousStatusRef.current;
    previousStatusRef.current = status;
    if (previous === status) return;
    const button = buttonRef.current;
    if (status === "success" && burstOnSuccessRef.current && !shouldReduceMotion && button) {
      setBurst({ id: Date.now(), originX: pressXRef.current ?? button.offsetWidth / 2, color: burstColor(button, variant) });
    }
    if (status === "error" && !shouldReduceMotion) {
      shake.start(SHAKE, { duration: 0.32, ease: "easeOut" });
    }
  }, [status, shouldReduceMotion, shake, variant]);

  const settle = (next: "success" | "error") => {
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setStatus(next);
    resetRef.current = setTimeout(
      () => {
        if (mountedRef.current) setStatus("idle");
        resetRef.current = null;
      },
      next === "success" ? successDuration : errorDuration,
    );
  };

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    // Ignored while an action runs. The ref (not the state) is what makes two clicks in the same tick safe.
    if (inFlightRef.current || status === "pending") {
      event.preventDefault();
      return;
    }
    // While "success" is showing, a labelled button does not take another submission (a quick double tap must not log twice).
    // The round checks stay clickable so a habit can be undone straight away.
    if (status === "success" && variant !== "icon") {
      event.preventDefault();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    pressXRef.current = event.clientX === 0 && event.clientY === 0 ? null : event.clientX - rect.left;
    burstOnSuccessRef.current = particles;
    if (resetRef.current) {
      clearTimeout(resetRef.current);
      resetRef.current = null;
    }

    inFlightRef.current = true;
    let result: unknown;
    try {
      result = onClick?.(event);
    } catch (error) {
      settle("error");
      onError?.(error);
      return;
    }
    if (event.defaultPrevented) {
      inFlightRef.current = false; // cancelled (for example validation failed): show nothing
      return;
    }
    if (!isPromiseLike(result)) {
      settle("success");
      onSuccess?.();
      return;
    }

    runRef.current += 1;
    const run = runRef.current;
    setStatus("pending");
    Promise.resolve(result).then(
      () => {
        if (run === runRef.current) {
          settle("success");
          onSuccess?.();
        }
      },
      (error: unknown) => {
        if (run === runRef.current) {
          settle("error");
          onError?.(error);
        }
      },
    );
  };

  const label = (() => {
    switch (status) {
      case "pending":
        return (
          <>
            <Spinner />
            {pendingLabel}
          </>
        );
      case "success":
        return (
          <>
            <Check />
            {successLabel}
          </>
        );
      case "error":
        return (
          <>
            <AlertCircle aria-hidden="true" />
            {errorLabel}
          </>
        );
      default:
        return (
          <>
            {children}
            {icon}
          </>
        );
    }
  })();

  const spoken = announce ?? {
    pending: typeof pendingLabel === "string" ? pendingLabel : "Working",
    success: typeof successLabel === "string" ? successLabel : "Done",
    error: typeof errorLabel === "string" ? errorLabel : "Failed",
  };

  return (
    <MotionConfig reducedMotion="user">
      <span aria-live="polite" className="sr-only">
        {status === "pending" && spoken.pending}
        {status === "success" && spoken.success}
        {status === "error" && spoken.error}
      </span>
      <motion.button
        animate={sizeWidth && width !== undefined ? { width } : undefined}
        aria-busy={status === "pending" || undefined}
        aria-disabled={status === "pending" || undefined}
        className={cn(
          VARIANTS[variant],
          "group/status relative overflow-visible",
          "transition-[background-color,color,opacity] duration-200 ease-out",
          status === "error" && variant !== "icon" && "!bg-red-600 !text-white hover:!bg-red-600/90",
          status === "error" && variant === "icon" && "!text-red-500",
          className,
        )}
        data-status={status}
        disabled={disabled}
        onClick={handleClick}
        ref={buttonRef}
        transition={shouldReduceMotion ? { duration: 0 } : WIDTH_TRANSITION}
        type="button"
        {...props}
      >
        {burst && <Burst color={burst.color} key={burst.id} onDone={() => setBurst(null)} originX={burst.originX} />}
        <motion.span animate={shake} className={cn("relative flex items-center justify-center self-stretch overflow-hidden", variant === "icon" ? "" : "-my-2 py-2")} ref={contentRef}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap"
              data-label={status}
              exit={{ opacity: 0, y: -8, filter: "blur(2px)" }}
              initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
              key={status}
              transition={LABEL_TRANSITION}
            >
              {label}
            </motion.span>
          </AnimatePresence>
        </motion.span>
      </motion.button>
    </MotionConfig>
  );
}
