'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../Icon';
import { useI18n } from '../../../../components/I18nProvider';

const focusable = ['button:not(:disabled)', 'a[href]', 'input:not(:disabled)', 'select:not(:disabled)', 'textarea:not(:disabled)', 'summary', 'audio[controls]', 'video[controls]', '[tabindex="0"]'].join(',');
export function ControlChip({ icon, label, value, children, testId, open, onOpenChange, keepMounted = false, wide = false }) {
  const { t } = useI18n();
  const [localOpen, setLocalOpen] = useState(false);
  const [phone, setPhone] = useState(false);
  const [position, setPosition] = useState({});
  const shown = open ?? localOpen;
  const change = next => { setLocalOpen(next); onOpenChange?.(next); };
  const trigger = useRef(null), dialog = useRef(null), root = useRef(null);
  const id = useId();
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const update = () => setPhone(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!shown) return undefined;
    const place = () => {
      const rect = trigger.current.getBoundingClientRect();
      const width = dialog.current?.getBoundingClientRect().width || 320;
      setPosition({ left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)), top: Math.min(rect.bottom + 8, window.innerHeight - 160), maxHeight: `${Math.max(120, window.innerHeight - rect.bottom - 24)}px` });
    };
    place(); window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    const frame = requestAnimationFrame(() => {
      if (!dialog.current?.contains(document.activeElement)) (dialog.current?.querySelector(focusable) || dialog.current)?.focus();
    });
    const close = () => { setLocalOpen(false); onOpenChange?.(false); };
    const outside = event => { if (!root.current?.contains(event.target)) close(); };
    const key = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
      if (event.key !== 'Tab') return;
      const items = [...dialog.current.querySelectorAll(focusable)].filter(el => el.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (!first) { event.preventDefault(); dialog.current.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    const button = trigger.current;
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
      button?.focus({ preventScroll: true });
    };
  }, [shown, onOpenChange, wide]);
  return <div ref={root} className="relative min-w-0 max-w-full">
    <button ref={trigger} type="button" data-testid={testId} aria-haspopup="dialog" aria-expanded={shown} aria-controls={shown || keepMounted ? id : undefined}
      aria-label={value ? `${label}: ${value}` : label} onClick={() => change(!shown)}
      className="flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-vx-border bg-vx-panel px-3 text-sm text-vx-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
      <Icon name={icon} size={20} /><span className="truncate">{value || label}</span>
    </button>
    {(shown || keepMounted) && <div hidden={!shown}>
      {phone && <div className="fixed inset-0 z-40 bg-vx-base/80" onClick={() => change(false)} />}
      <div ref={dialog} id={id} role="dialog" aria-label={label} aria-modal={phone || undefined} tabIndex={-1} style={phone ? undefined : position}
        className={phone ? '@container fixed inset-x-0 bottom-0 z-50 max-h-[80dvh] overflow-y-auto rounded-t-3xl border border-vx-border bg-vx-panel p-4' : `@container fixed z-50 ${wide ? 'w-[min(42rem,calc(100vw-2rem))]' : 'w-80'} max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-4`}>
        <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-bold">{label}</h2>
          <button type="button" aria-label={t('create.oneScreen.close')} onClick={() => change(false)} className="grid min-h-11 min-w-11 place-items-center rounded-xl focus-visible:outline-2 focus-visible:outline-vx-accent"><Icon name="close" size={20} /></button>
        </div><div className="space-y-3 [&_button]:min-h-11 [&_button]:min-w-11 [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-vx-accent [&_summary]:min-h-11 [&_summary:focus-visible]:outline-2 [&_summary:focus-visible]:outline-vx-accent [&_input[type=range]]:min-h-11 [&_.border-dashed]:border-solid">{children}</div>
      </div>
    </div>}
  </div>;
}

export function ControlSelect({ label, options, value, onChange, disabled, formatOption = option => option }) {
  return <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
    className="min-h-11 w-full rounded-xl border border-vx-border bg-vx-base px-3 text-sm text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-40">
    {options.map(option => <option key={option} value={option}>{formatOption(option)}</option>)}
  </select>;
}
