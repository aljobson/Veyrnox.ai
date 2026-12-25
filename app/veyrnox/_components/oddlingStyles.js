// Class strings shared by the Oddling Studio pieces.
export const chip = (on) => `rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors pointer-coarse:min-h-11 ${
  on ? 'border-vx-accent bg-vx-accent/[0.09] text-vx-accent' : 'border-vx-border bg-vx-base text-vx-fg-muted hover:border-vx-fg/30 hover:text-vx-fg'
}`;

export const field = 'w-full rounded-xl border border-vx-field bg-vx-base px-3 py-2.5 text-sm text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-hidden';

export const fieldLabel = 'mb-1 block text-xs font-semibold text-vx-fg-muted';

export const segment = (on) => `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-bold transition-colors pointer-coarse:min-h-11 ${
  on ? 'bg-vx-accent/[0.12] text-vx-accent' : 'text-vx-fg-muted hover:text-vx-fg'
}`;
