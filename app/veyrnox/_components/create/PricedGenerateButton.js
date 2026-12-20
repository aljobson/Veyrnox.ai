'use client';
import { ParticleButton } from '@/components/ParticleButton';
import { usePriceChange } from '../../_lib/usePriceChange';

/** `amount` is the known price behind `price`, or null while it is unknown; `amountKind` says which prices compare. */
export function PricedGenerateButton({ label, price, amount = null, amountKind = null, disabled, onClick, ariaLabel, describedBy, assistantTarget, finePrint = null }) {
  const { note, spoken } = usePriceChange(amount, amountKind, price);
  const visibleText = price == null ? label : `${label} · ${price}`;
  const accessibleLabel = ariaLabel && visibleText && !ariaLabel.toLowerCase().includes(visibleText.toLowerCase())
    ? `${visibleText} (${ariaLabel})`
    : ariaLabel;
  return <>
    <ParticleButton disabled={disabled} onClick={onClick} aria-label={accessibleLabel} aria-describedby={describedBy} data-assistant-target={assistantTarget}
      className="scroll-mt-24 flex min-h-13 w-full items-center justify-center rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink hover:bg-vx-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:transform-none">
      {visibleText}
    </ParticleButton>
    {note || finePrint ? <div className="mt-2 flex flex-wrap justify-center gap-x-3 text-center text-[11px] text-vx-fg-muted">
      {note ? <span data-price-change aria-hidden="true" className="font-bold text-vx-fg-body">{note}</span> : null}
      {finePrint ? <span>{finePrint}</span> : null}
    </div> : null}
    <span role="status" className="sr-only">{spoken}</span>
  </>;
}
