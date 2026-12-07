import { PHOSPHOR } from './phosphorIcons.mjs';

// The app's one icon component: Phosphor regular, outline, in the current text colour. Decorative: the control
// that holds an icon carries its name. Never type a character (✓ ✕ ★ ✦) in place of one.
export function Icon({ name, size = 16, className = '' }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 256 256" width={size} height={size} fill="currentColor" className={`shrink-0 ${className}`}>
      <path d={PHOSPHOR[name]} />
    </svg>
  );
}
