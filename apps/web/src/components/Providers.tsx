"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { LevelModeProvider } from "@/components/LevelMode";
import { useToastStore } from "@/store/toast";

function Toasts() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`glass-solid animate-fade-up px-4 py-3 text-left text-sm ${
            t.kind === "error"
              ? "border-red-500/40 text-red-200"
              : t.kind === "info"
                ? "border-white/20 text-ink"
                : "border-neon-500/40 text-white"
          }`}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } }));
  return (
    <QueryClientProvider client={client}>
      <LevelModeProvider>
        {children}
        <Toasts />
      </LevelModeProvider>
    </QueryClientProvider>
  );
}
