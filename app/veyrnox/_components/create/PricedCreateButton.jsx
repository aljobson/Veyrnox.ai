import { usePriceChange } from '../../_lib/usePriceChange';

function TrackedCreateButton({ amount, amountKind, ...props }) {
  const { note, spoken } = usePriceChange(amount, amountKind, props.creditsText);
  return <>
    <CreateButton {...props} note={note} />
    <span role="status" className="sr-only">{spoken}</span>
  </>;
}

function CreateButton({ label, creditsText, disabled, busyText, finePrint, onPress, describedBy, testId, busy, nonPayment = false, note = '', ...rest }) {
  const aria = Object.fromEntries(Object.entries(rest).filter(([key]) => key.startsWith('aria-')));
  return <div>
    <button data-priced-create-press aria-describedby={describedBy} {...aria} data-testid={testId} aria-busy={busy === undefined ? aria['aria-busy'] : Boolean(busy)} type="button" onClick={onPress} disabled={disabled || busy || (!nonPayment && (typeof creditsText !== 'string' || !creditsText.trim()))} className="min-h-13 w-full rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
      {busyText || <>{label}{creditsText ? ` · ${creditsText}` : ''}</>}
    </button>
    {note ? <p data-price-change aria-hidden="true" className="mt-2 text-center text-xs font-bold text-vx-fg-body">{note}</p> : null}
    {finePrint ? <p className="mt-2 text-center text-xs text-vx-fg-muted">{finePrint}</p> : null}
  </div>;
}

/**
 * Pass `amount` only where a setting on the same screen moves a price we already know: the button then shows the change.
 * Give null while the price is unknown. A reviewed, expiring quote passes nothing, so two quotes are never compared.
 */
export function PricedCreateButton({ amount, amountKind = null, ...props }) {
  return amount === undefined ? CreateButton(props) : <TrackedCreateButton {...props} amount={amount} amountKind={amountKind} />;
}
