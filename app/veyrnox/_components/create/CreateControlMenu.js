'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../Icon';

const focusable = ['button:not([disabled])', 'a[href]', 'input:not([disabled])', 'select:not([disabled])', 'textarea:not([disabled])', '[tabindex="0"]'].join(', ');
const findTarget = (root, target) => [...(root?.querySelectorAll('[data-assistant-target]') || [])].find(node => node.dataset.assistantTarget === target);

// Panels remain mounted: character passports and other stateful controls initialise once.
export function CreateControlMenu({ label, value, valueText, icon = 'sliders', children, assistantTarget, disabled = false,
  open: controlledOpen, onOpenChange, closeLabel, closeOnSelect = true, triggerProps = {}, ...props }) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const root = useRef(null), trigger = useRef(null), panel = useRef(null);
  const requestedTarget = useRef(null);
  const id = useId();
  const changeOpen = useCallback(next => {
    if (controlledOpen === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  }, [controlledOpen, onOpenChange]);
  const close = useCallback(() => { requestedTarget.current = null; changeOpen(false); trigger.current?.focus({ preventScroll: true }); }, [changeOpen]);
  useEffect(() => {
    const reveal = event => {
      const target = event.detail?.target;
      if (disabled || !target || (target !== assistantTarget && !findTarget(root.current, target))) return;
      requestedTarget.current = target;
      changeOpen(true);
    };
    window.addEventListener('vx:open-create-target', reveal);
    return () => window.removeEventListener('vx:open-create-target', reveal);
  }, [assistantTarget, changeOpen, disabled]);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const section = requestedTarget.current && findTarget(panel.current, requestedTarget.current);
      const within = section || panel.current;
      const choices = [...within.querySelectorAll('[aria-pressed="true"]'), ...within.querySelectorAll(focusable)];
      const first = choices.find(node => node.getClientRects().length && !node.disabled);
      (first || within).focus({ preventScroll: true });
    });
    const away = event => { if (!root.current?.contains(event.target)) close(); };
    // Focus enters the panel one frame after it opens, so Escape is heard on the whole page, not only in the panel.
    // A menu open inside this one, or a dialog over the page, closes first.
    const escape = event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (panel.current?.querySelector('[data-create-chip-panel]:not([hidden])') || document.querySelector('dialog[open]')) return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    const key = event => {
      if (event.key !== 'Tab') return;
      const choices = [...panel.current.querySelectorAll(focusable)].filter(node => node.getClientRects().length);
      const first = choices[0], last = choices.at(-1);
      if (!first) { event.preventDefault(); panel.current.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    panel.current?.addEventListener('keydown', key);
    const currentPanel = panel.current;
    return () => { cancelAnimationFrame(frame); document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); currentPanel?.removeEventListener('keydown', key); };
  }, [open, close]);
  return <div {...props} data-create-chip ref={root} data-assistant-target={assistantTarget} className={`relative min-w-0 scroll-mt-24 ${open ? 'z-[75]' : ''}`}>
    <button {...triggerProps} ref={trigger} type="button" disabled={disabled} aria-haspopup="dialog" aria-controls={id} aria-expanded={open} aria-label={`${label}: ${valueText ?? value ?? ''}`}
      onClick={() => open ? close() : changeOpen(true)} className="inline-flex min-h-12 max-w-full items-center gap-2 rounded-full border border-vx-border bg-vx-panel px-3 text-xs font-medium text-vx-fg hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50">
      <Icon name={icon} size={20} /><span className="max-w-36 truncate">{value || label}</span><Icon name="chevronDown" size={20} />
    </button>
    <div hidden={!open} className="fixed inset-0 bg-vx-base/80 sm:hidden" onPointerDown={close} aria-hidden="true" />
    <div data-create-chip-panel id={id} ref={panel} role="dialog" aria-label={label} hidden={!open} tabIndex={-1}
      onClick={event => { if (closeOnSelect && event.target.closest('button[data-chip-option]')) close(); }}
      className="fixed inset-x-0 bottom-0 max-h-[80svh] overflow-y-auto overscroll-contain rounded-t-2xl border border-vx-border bg-vx-panel p-4 sm:absolute sm:inset-x-auto sm:bottom-auto sm:start-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-2rem)] sm:rounded-2xl">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-bold">{label}</span>
        <button type="button" aria-label={closeLabel || label} onClick={close} className="grid size-12 place-items-center rounded-xl text-vx-fg-muted focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" size={20} /></button>
      </div>
      {children}
    </div>
  </div>;
}
