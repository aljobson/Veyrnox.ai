'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useI18n } from '../../../components/I18nProvider';
import { CreateControlMenu } from './create/CreateControlMenu';

// One compact chip that shows the current choice and opens a small menu of the others.
// The group name is passed as aria-label so Vey's knowledge scan reads it. Used in the prompt box toolbar so ratio, size, length and count live beside the prompt.
function UpwardChipSelect({ 'aria-label': label, options, value, onChange, formatOption = (option) => option, formatValue, assistantTarget, disabled = false, icon }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null), trigger = useRef(null);
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!root.current?.contains(event.target)) setOpen(false); };
    const key = (event) => { if (event.key !== 'Escape') return; event.preventDefault(); setOpen(false); trigger.current?.focus({ preventScroll: true }); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const shown = (formatValue || formatOption)(value);
  return (
    <div ref={root} role="group" aria-label={label} data-assistant-target={assistantTarget} className="relative shrink-0 scroll-mt-24">
      <button ref={trigger} type="button" disabled={disabled} aria-haspopup="true" aria-expanded={open} aria-label={`${label}: ${shown}`} onClick={() => setOpen((v) => !v)}
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-vx-border bg-vx-base px-3 text-xs font-semibold text-vx-fg transition-colors hover:border-vx-accent disabled:opacity-50 pointer-coarse:h-12">
        {icon && <Icon name={icon} size={20} />}
        <span className="max-w-32 truncate">{shown}</span>
        <Icon name="chevronDown" size={10} />
      </button>
      {open && (
        <div className="vx-menu-in origin-bottom-left rtl:origin-bottom-right absolute bottom-full start-0 z-40 mb-2 flex max-h-72 min-w-44 flex-col gap-1 overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-2 shadow-2xl">
          {options.map((option) => (
            <button key={option} type="button" aria-pressed={value === option} onClick={() => { onChange(option); close(); }}
              className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-xs font-semibold ${value === option ? 'border-vx-accent bg-vx-accent/[0.1] text-vx-accent' : 'border-transparent text-vx-fg-muted hover:bg-vx-fg/[0.05] hover:text-vx-fg'}`}>
              {formatOption(option)}{value === option ? <Icon name="check" size={14} /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChipSelect({ 'aria-label': label, options, value, onChange, formatOption = option => option, formatValue, assistantTarget, disabled = false, placement = 'up', icon }) {
  const { t } = useI18n();
  if (placement === 'up') return <UpwardChipSelect aria-label={label} options={options} value={value} onChange={onChange} formatOption={formatOption} formatValue={formatValue} assistantTarget={assistantTarget} disabled={disabled} icon={icon} />;
  const shown = (formatValue || formatOption)(value);
  return <CreateControlMenu label={label} value={shown} icon={icon} assistantTarget={assistantTarget} disabled={disabled} closeLabel={t('app.templates.close')}>
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      {options.map(option => <button key={option} type="button" data-chip-option aria-pressed={value === option} onClick={() => onChange(option)}
        className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start text-xs font-bold focus-visible:outline-2 focus-visible:outline-vx-accent ${value === option ? 'border-vx-accent text-vx-accent' : 'border-transparent text-vx-fg-muted hover:text-vx-fg'}`}>
        {formatOption(option)}{value === option ? <Icon name="check" size={14} /> : null}
      </button>)}
    </div>
  </CreateControlMenu>;
}
