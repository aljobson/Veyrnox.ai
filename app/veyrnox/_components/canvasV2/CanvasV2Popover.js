'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';

export const POPOVER = 'rounded-2xl border border-vx-border-boost bg-[#111216] shadow-[0_12px_32px_rgba(0,0,0,.5)]';
export const ICON_BUTTON = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#F7F8FA] hover:bg-[#2A2D34] focus-visible:outline-2 focus-visible:outline-vx-accent aria-disabled:cursor-not-allowed aria-disabled:text-[#6B7080] aria-pressed:text-vx-accent';

/** A button that opens a small panel. Escape or a press outside closes it, and Escape returns focus to the button. */
export function CanvasV2Popover({ label, trigger, triggerClassName = ICON_BUTTON, panelClassName = '', wrapperClassName = '', chevron = false, disabled, style, children }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!wrap.current?.contains(event.target)) setOpen(false); };
    const escape = event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  return <div ref={wrap} style={style} className={wrapperClassName || 'relative'} onPointerDown={event => event.stopPropagation()}>
    <button ref={button} type="button" aria-label={label} title={label} aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)} className={triggerClassName}>
      {typeof trigger === 'function' ? trigger(open) : trigger}
      {chevron && <Icon name={open ? 'chevronUp' : 'chevronDown'} size={12} />}
    </button>
    {open && <div role="group" aria-label={label} onWheel={event => event.stopPropagation()} className={`absolute z-40 ${POPOVER} ${panelClassName}`}>{children(() => { setOpen(false); button.current?.focus(); })}</div>}
  </div>;
}

/** One row of a menu: an icon tile and a name. */
export function CanvasV2MenuItem({ icon, label, hint, onClick, checked }) {
  return <button type="button" onClick={onClick} aria-pressed={checked} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-start text-sm font-medium text-[#F7F8FA] hover:bg-[#202227] focus-visible:outline-2 focus-visible:outline-vx-accent">
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1B1D22]"><Icon name={icon} size={16} /></span>
    <span className="min-w-0 flex-1">{label}</span>
    {hint && <kbd className="text-xs text-[#B6BBC5]">{hint}</kbd>}
    {checked && <Icon name="check" size={16} className="text-vx-accent" />}
  </button>;
}
