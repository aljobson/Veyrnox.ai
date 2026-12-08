'use client';
import { ParticleButton } from '@/components/ParticleButton';

export function PricedGenerateButton({ label, price, disabled, onClick, ariaLabel, describedBy, assistantTarget }) {
  return <ParticleButton disabled={disabled} onClick={onClick} aria-label={ariaLabel} aria-describedby={describedBy} data-assistant-target={assistantTarget}
    className="scroll-mt-24 flex h-13 w-full items-center justify-center rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink hover:bg-vx-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:transform-none">
    {price == null ? label : `${label} · ${price}`}
  </ParticleButton>;
}
