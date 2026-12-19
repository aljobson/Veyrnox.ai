import { Icon } from '../Icon';

export function ControlChip({ icon, label, value, pressed, expanded, onClick, disabled, iconOnly = false, 'aria-label': ariaLabel, buttonRef, testId, 'aria-controls': ariaControls }) {
  return <button ref={buttonRef} type="button" onClick={onClick} disabled={disabled} data-testid={testId} aria-controls={ariaControls}
    aria-label={ariaLabel || `${label}${value ? `: ${value}` : ''}`} aria-pressed={pressed}
    aria-haspopup={expanded === undefined ? undefined : 'dialog'} aria-expanded={expanded}
    className={`inline-flex max-w-full items-center justify-center gap-1 rounded-full border bg-vx-panel text-xs text-vx-fg disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent ${iconOnly ? 'h-12 w-12' : 'min-h-12 w-full px-2'} ${pressed ? 'border-vx-accent' : 'border-vx-border'}`}>
    <Icon name={icon} size={20} className="h-5 w-5 shrink-0" />
    {!iconOnly && <span className="min-w-0 truncate">{value || label}</span>}
    {pressed && !iconOnly ? <Icon name="check" size={14} className="shrink-0 text-vx-accent" /> : null}
  </button>;
}
