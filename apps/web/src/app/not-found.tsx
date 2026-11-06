import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="glass w-full max-w-md space-y-4 p-8 text-center">
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <p className="text-sm text-white/70">That page does not exist.</p>
        <Link href="/dashboard" className="btn">Back to the dashboard</Link>
      </div>
    </main>
  );
}
