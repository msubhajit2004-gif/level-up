"use client";

import { usePathname } from "next/navigation";
import { createElement, useEffect, useSyncExternalStore, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode } from "react";
import { EMPTY_FX, fxAttrs, fxSlug, readFxMap, subscribeFx } from "@/lib/textFx";

/** Targets seen so far this visit, so Settings can list "every text element you can style" without a hand-kept list. */
const seen = new Map<string, string>();
const seenListeners = new Set<() => void>();
let seenSnapshot: [string, string][] = [];
export const subscribeSeen = (fn: () => void) => {
  seenListeners.add(fn);
  return () => void seenListeners.delete(fn);
};
export const getSeen = () => seenSnapshot;
function register(id: string, label: string) {
  if (seen.get(id) === label) return;
  seen.set(id, label);
  seenSnapshot = [...seen.entries()];
  seenListeners.forEach((fn) => fn());
}

/** The settings for one id. Re-renders only when the stored settings change. */
export function useFx(id: string) {
  const map = useSyncExternalStore(subscribeFx, readFxMap, () => EMPTY_FX);
  return map[id];
}

type Props = {
  /** This element's own id. Two elements with different ids can never affect each other. */
  fx: string;
  /** Name shown in Settings. */
  label?: string;
  /** Make the id unique to the current page (use for generic components that appear on many pages, like card headings). */
  perPage?: boolean;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "style" | "className" | "children">;

/**
 * Text with its own, independent effects. With no settings it renders the element exactly as written (only a data-fx marker is
 * added). Settings are looked up by `fx` alone, and the resulting attributes/variables are written onto THIS element only.
 */
export function FxText({ fx, label, perPage = false, as = "span", className, style, children, ...rest }: Props) {
  const pathname = usePathname();
  const id = perPage ? `${fx}@${pathname}` : fx;
  const settings = useFx(id);
  useEffect(() => register(id, label ?? fx), [id, label, fx]);
  const { attrs, style: vars } = fxAttrs(settings);
  return createElement(as, { ...rest, ...attrs, "data-fx": id, className, style: { ...style, ...vars } }, children);
}
