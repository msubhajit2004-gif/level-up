"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Keeps an item on screen for a moment after it has been completed, so the success animation on its button can be seen
 * instead of the row vanishing the instant the data refreshes. UI state only: nothing here touches the data.
 *
 *   hold(item)       when the action starts (the item is remembered)
 *   releaseSoon(id)  when it succeeded (it is let go after `ms`)
 *   release(id)      when it failed (let go at once)
 *   merge(list)      the list from the server plus any held items the server no longer returns, newest first
 */
export function useHold<T extends { id: string; created_at?: string }>(ms = 1500) {
  const [held, setHeld] = useState<T[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  const hold = useCallback((item: T) => setHeld((h) => (h.some((x) => x.id === item.id) ? h : [...h, item])), []);
  const release = useCallback((id: string) => setHeld((h) => h.filter((x) => x.id !== id)), []);
  const releaseSoon = useCallback(
    (id: string) => {
      const t = setTimeout(() => {
        timers.current.delete(t);
        release(id);
      }, ms);
      timers.current.add(t);
    },
    [ms, release],
  );
  const ids = useMemo(() => new Set(held.map((h) => h.id)), [held]);
  const merge = useCallback(
    (list: T[]) => {
      const extra = held.filter((h) => !list.some((l) => l.id === h.id));
      if (extra.length === 0) return list;
      return [...list, ...extra].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
    },
    [held],
  );
  return { hold, release, releaseSoon, ids, merge };
}
