'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '../Modal';
import { Icon } from '../Icon';
import { ControlChip } from './ControlChip';

const EDGE = 8;
// How far to move a floating panel so both its sides stay on the page. The inline start wins when it cannot fit.
export function panelShift({ left, right }, width, rtl) {
  const fromLeft = Math.max(0, EDGE - left), fromRight = Math.min(0, width - EDGE - right);
  return rtl ? fromRight || fromLeft : fromLeft || fromRight;
}

export function ControlPopover({ icon, label, value, children, disabled, iconOnly, closeLabel, alignEnd = false, keepMounted = false, open: controlledOpen, onOpenChange, wide = false, testId, pinnedPrompt, promptLabel }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen === undefined ? localOpen : controlledOpen;
  const setOpen = useCallback(next => {
    if (controlledOpen === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);
  const [small, setSmall] = useState(false);
  const root = useRef(null), trigger = useRef(null), panel = useRef(null);
  const id = useId();
  const restoreFocusRef = useRef(true);
  const wasOpen = useRef(false), closedHere = useRef(false);
  const close = useCallback(({ restoreFocus = false } = {}) => { closedHere.current = true; restoreFocusRef.current = restoreFocus; setOpen(false); if (restoreFocus) trigger.current?.focus(); }, [setOpen]);
  useEffect(() => {
    if (open) restoreFocusRef.current = true;
    else if (wasOpen.current && restoreFocusRef.current && !closedHere.current) trigger.current?.focus();
    closedHere.current = false;
    wasOpen.current = open;
  }, [open]);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const update = () => setSmall(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    if (!open || small || !panel.current?.getBoundingClientRect) return undefined;
    const node = panel.current;
    const place = () => {
      node.style.translate = 'none';
      const shift = panelShift(node.getBoundingClientRect(), document.documentElement.clientWidth, getComputedStyle(node).direction === 'rtl');
      node.style.translate = shift ? `${shift}px` : '';
    };
    place(); window.addEventListener('resize', place);
    return () => { window.removeEventListener('resize', place); node.style.translate = ''; };
  }, [open, small]);
  useEffect(() => {
    if (!open || (small && !keepMounted)) return undefined;
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    const pointer = (event) => { if (!root.current?.contains(event.target)) close(); };
    const key = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); close({ restoreFocus: true }); }
      if (event.key !== 'Tab' || !small) return;
      const items = [...panel.current.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
        .filter(node => !node.matches(':disabled') && node.tabIndex >= 0 && node.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); panel.current.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('pointerdown', pointer); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', key); };
  }, [open, small, keepMounted, close]);
  const header = <div className="mb-3 flex items-center justify-between gap-3"><strong>{label}</strong><button type="button" onClick={() => close({ restoreFocus: true })} aria-label={closeLabel || label} className="grid h-12 w-12 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" size={20} /></button></div>;
  const pinned = small && pinnedPrompt;
  const sheetClass = `max-h-[80dvh] w-full ${pinned ? ['flex', 'flex-col', 'overflow-hidden'].join(' ') : 'overflow-y-auto'} @container rounded-t-3xl border border-vx-border bg-vx-panel p-4 pb-8`;
  const content = pinned ? <>
    {header}
    <div role="group" aria-label={promptLabel} dir="auto" tabIndex={0} data-testid="music-video-prompt"
      className="mb-3 max-h-[3lh] shrink-0 overflow-y-auto whitespace-pre-wrap text-sm leading-5 [overflow-wrap:anywhere]">{pinnedPrompt}</div>
    <div className="min-h-[0px] overflow-y-auto p-1" style={{ scrollPaddingBlock: 6 }}
      onFocus={event => event.target.scrollIntoView({ block: 'nearest' })}>{children}</div>
  </> : <>{header}{children}</>;
  return <div ref={root} className="relative">
    <ControlChip buttonRef={trigger} icon={icon} label={label} value={value} expanded={open} onClick={() => setOpen(!open)} disabled={disabled} iconOnly={iconOnly} testId={testId} aria-controls={open || keepMounted ? id : undefined} />
    {(open || keepMounted) && (small && !keepMounted ? <Modal id={id} data-create-control restoreFocusRef={restoreFocusRef} onCancel={event => close({ restoreFocus: event?.type === 'cancel' })} aria-label={label} className="items-end bg-vx-base/60"><section className={sheetClass}>{content}</section></Modal>
      : <>
        {small && <div hidden={!open} className="fixed inset-0 z-40 bg-vx-base/60" onPointerDown={() => close({ restoreFocus: true })} />}
        <div id={id} hidden={keepMounted ? !open : undefined} data-create-control ref={panel} tabIndex={-1} role="dialog" aria-modal={small || undefined} onBlur={event => { if (event.relatedTarget && !root.current?.contains(event.relatedTarget)) close(); }} aria-label={label}
          className={small ? `fixed inset-x-0 bottom-0 z-50 ${sheetClass}` : `absolute ${alignEnd ? 'end-0' : 'start-0'} top-full z-30 mt-2 max-h-[65dvh] ${wide ? 'w-[min(42rem,calc(100vw-2rem))]' : 'w-72'} overflow-y-auto @container rounded-2xl border border-vx-border bg-vx-panel p-4`}>{content}</div>
      </>)}
  </div>;
}
