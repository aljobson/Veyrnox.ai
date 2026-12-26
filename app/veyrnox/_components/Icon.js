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

// An icon on a soft tile, for the start of a section heading or a row.
export function IconTile({ name, tone = 'text-vx-accent' }) {
  return <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-vx-fg/[0.06] ${tone}`}><Icon name={name} size={18} /></span>;
}

// A full-width link: icon, name, arrow.
export function IconRow({ as: Tag = 'a', icon, children, ...props }) {
  return (
    <Tag {...props} className="flex min-h-13 items-center gap-3 px-5 py-3 text-vx-fg transition-colors hover:bg-vx-fg/[0.05] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vx-accent">
      <IconTile name={icon} />
      <span className="min-w-0 flex-1 font-bold">{children}</span>
      <Icon name="chevronRight" className="text-vx-fg-muted rtl:-scale-x-100" />
    </Tag>
  );
}
