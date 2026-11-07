import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="glass-solid w-full max-w-md space-y-4 p-8 text-center">
        <h1 className="text-2xl font-medium">Page not found</h1>
        <p className="text-sm text-ink-2">That page does not exist.</p>
        <Link href="/dashboard" className="btn">Back to the dashboard</Link>
      </div>
    </main>
  );
}
