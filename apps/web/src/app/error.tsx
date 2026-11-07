"use client";

import { useEffect } from "react";

/** Catches unexpected errors in any page and offers a retry instead of a blank screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="glass-solid w-full max-w-md space-y-4 p-8 text-center" role="alert">
        <h1 className="text-2xl font-medium">Something went wrong</h1>
        <p className="text-sm text-ink-2">An unexpected error stopped this page from loading. Your data is safe. Try again, and if it keeps happening, sign out and back in.</p>
        <button className="btn" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
