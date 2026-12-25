// The balance is shown once, in the app top bar; the page keeps the number as data-balance for tests (as Make a Song, #3092).
export function CreatePageLayout({ title, modes, balance, children, results, headingRef, stacked = false }) {
  return <div data-testid="create-shell" data-balance={balance ?? undefined} className={`mx-auto w-full px-4 pb-8 pt-4 sm:px-8 sm:pt-6 ${stacked ? 'max-w-3xl' : 'max-w-7xl'}`}>
    <header className="mb-4 flex flex-wrap items-center gap-3">
      <h1 ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 font-vx text-xl font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-vx-accent sm:text-3xl">{title}</h1>
      {modes}
    </header>
    <div className={stacked ? 'grid gap-8' : 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]'}>
      <div className="min-w-0 space-y-3">{children}</div>
      {results && <aside className="min-w-0">{results}</aside>}
    </div>
  </div>;
}
