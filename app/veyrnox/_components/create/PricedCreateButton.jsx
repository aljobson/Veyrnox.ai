export function PricedCreateButton({ label, creditsText, disabled, busyText, finePrint, onPress, describedBy, testId, busy, nonPayment = false, ...rest }) {
  const aria = Object.fromEntries(Object.entries(rest).filter(([key]) => key.startsWith('aria-')));
  return <div>
    <button data-priced-create-press aria-describedby={describedBy} {...aria} data-testid={testId} aria-busy={busy === undefined ? aria['aria-busy'] : Boolean(busy)} type="button" onClick={onPress} disabled={disabled || busy || (!nonPayment && (typeof creditsText !== 'string' || !creditsText.trim()))} className="min-h-13 w-full rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
      {busyText || <>{label}{creditsText ? ` · ${creditsText}` : ''}</>}
    </button>
    {finePrint ? <p className="mt-2 text-center text-xs text-vx-fg-muted">{finePrint}</p> : null}
  </div>;
}
