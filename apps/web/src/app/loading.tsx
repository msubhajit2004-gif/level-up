/** Route-change skeleton: a dim lit-segment bar and ruled placeholder rows that match the page layout. */
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pt-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      <div className="h-10 w-48 bg-[#17191a]" aria-hidden />
      <div className="segments mt-6 h-3 w-full bg-[#2a2d2e]" aria-hidden />
      <div className="mt-6" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="row">
            <div className="h-4 flex-1 bg-[#17191a]" />
            <div className="h-4 w-12 bg-[#17191a]" />
          </div>
        ))}
      </div>
    </main>
  );
}
