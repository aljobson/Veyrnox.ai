'use client';
import { useEffect, useRef, useState } from 'react';
import { Modal } from '../Modal';
import { Icon } from '../Icon';
import { ControlChip } from './ControlChip';

export function ControlPopover({ icon, label, value, children, disabled, iconOnly, closeLabel, alignEnd = false }) {
  const [open, setOpen] = useState(false);
  const [small, setSmall] = useState(false);
  const root = useRef(null), trigger = useRef(null), panel = useRef(null);
  const restoreFocusRef = useRef(true);
  const close = ({ restoreFocus = false } = {}) => { restoreFocusRef.current = restoreFocus; setOpen(false); if (restoreFocus) trigger.current?.focus(); };
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const update = () => setSmall(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!open || small) return undefined;
    panel.current?.focus();
    const pointer = (event) => { if (!root.current?.contains(event.target)) close(); };
    const key = (event) => { if (event.key === 'Escape') { event.preventDefault(); close({ restoreFocus: true }); } };
    document.addEventListener('pointerdown', pointer); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', key); };
  }, [open, small]);
  const content = <><div className="mb-3 flex items-center justify-between gap-3"><strong>{label}</strong><button type="button" onClick={() => close({ restoreFocus: true })} aria-label={closeLabel || label} className="grid h-11 w-11 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" size={20} /></button></div>{children}</>;
  return <div ref={root} className="relative">
    <ControlChip buttonRef={trigger} icon={icon} label={label} value={value} expanded={open} onClick={() => setOpen(!open)} disabled={disabled} iconOnly={iconOnly} />
    {open && (small ? <Modal data-create-control restoreFocusRef={restoreFocusRef} onCancel={event => close({ restoreFocus: event?.type === 'cancel' })} aria-label={label} className="items-end bg-vx-base/60"><section className="max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl border border-vx-border bg-vx-panel p-4 pb-8">{content}</section></Modal>
      : <div data-create-control ref={panel} tabIndex={-1} role="dialog" onBlur={event => { if (!root.current?.contains(event.relatedTarget)) close(); }} aria-label={label} className={`absolute ${alignEnd ? 'end-0' : 'start-0'} top-full z-30 mt-2 max-h-[65dvh] w-72 overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-4`}>{content}</div>)}
  </div>;
}
