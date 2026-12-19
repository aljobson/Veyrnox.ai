'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { bigStep, sliderFraction, stepSlider } from '../_lib/liveSlider.mjs';

// Keeps focus when it has nothing left to undo: aria-disabled, not disabled. The slider speaks its own value,
// so this says only what a reset did, once.
function SliderReset({ label, atStart, shown, disabled, onReset }) {
  const { t } = useI18n();
  const [said, setSaid] = useState(false);
  useEffect(() => { if (!atStart) setSaid(false); }, [atStart]);
  return <>
    <button type="button" aria-disabled={atStart || disabled || undefined} disabled={disabled} aria-label={t('app.slider.resetLabel', { label })}
      onClick={() => { if (atStart) return; onReset(); setSaid(true); }}
      className="inline-flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-xl px-2 text-xs font-bold text-vx-fg-body underline underline-offset-4 hover:text-vx-fg focus-visible:outline-2 focus-visible:outline-vx-accent aria-disabled:cursor-default aria-disabled:no-underline aria-disabled:opacity-50">
      {t('app.slider.reset')}
    </button>
    <span role="status" className="sr-only">{said && atStart ? t('app.slider.resetDone', { label, value: shown }) : ''}</span>
  </>;
}

/**
 * The one slider for Create controls: a native range with its value above the thumb and a Reset.
 * `resetValue` is the value the control starts with. `disabledReason` is shown, not only announced.
 */
export function LiveSlider({ id, label, ariaLabel, value, min, max, step = 1, formatValue = String, onChange, resetValue, disabled = false, disabledReason, note }) {
  const shown = formatValue(value);
  const help = disabled && disabledReason ? disabledReason : note;
  const move = event => {
    const steps = bigStep({ key: event.key, shiftKey: event.shiftKey, rtl: getComputedStyle(event.currentTarget).direction === 'rtl' });
    if (!steps) return;
    event.preventDefault();
    const next = stepSlider({ value, min, max, step, steps });
    if (next !== Number(value)) onChange(next);
  };
  return <div className="vx-live-slider min-w-0" style={{ '--vx-slider-at': `${sliderFraction({ value, min, max }) * 100}%` }}>
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-2">
      <label htmlFor={id} className="min-w-0 break-words text-sm font-bold text-vx-fg-body">{label}</label>
      {resetValue === undefined ? null : <SliderReset label={ariaLabel || label} atStart={Number(value) === Number(resetValue)} shown={formatValue(resetValue)} disabled={disabled} onReset={() => onChange(Number(resetValue))} />}
    </div>
    <div className="vx-live-slider-value"><output htmlFor={id} aria-live="off">{shown}</output></div>
    <input id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={ariaLabel} aria-valuetext={shown}
      aria-describedby={help ? `${id}-help` : undefined} onKeyDown={move} onChange={event => onChange(Number(event.target.value))} className="vx-live-slider-input" />
    {help ? <p id={`${id}-help`} className="text-xs font-normal leading-5 text-vx-fg-muted">{help}</p> : null}
  </div>;
}
