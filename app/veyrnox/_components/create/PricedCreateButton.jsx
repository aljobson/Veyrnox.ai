'use client';
export function PricedCreateButton({ label, credits, busy, busyLabel, disabled, onClick, testId, ...rest }) {
  return <button {...rest} type="button" data-testid={testId ?? rest['data-testid']} onClick={onClick} disabled={disabled || busy} aria-busy={Boolean(busy)}
    className="flex min-h-13 w-full items-center justify-center gap-1 rounded-xl bg-vx-accent px-4 py-3 text-sm font-bold text-vx-accent-ink hover:bg-vx-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40">
    {busy && busyLabel ? busyLabel : label}{typeof credits === 'number' && <> · <span className="rounded-xl bg-vx-panel px-2 font-vx-mono text-vx-money">{credits} cr</span></>}
  </button>;
}
