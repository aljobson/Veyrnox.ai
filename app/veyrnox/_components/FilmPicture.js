'use client';

import { button, field } from './motionControls.js';
import { PICTURE_DEFAULT_ANGLE, PICTURE_LIMITS } from '../_lib/filmPicture.mjs';

export const picturePresets = [
  { key: 'enhance', values: { denoise: 20, exposure: 5, contrast: 12, saturation: 10, sharpness: 35 } },
  { key: 'animation', values: { denoise: 45, contrast: 6, saturation: 8, sharpness: 30 } },
  { key: 'denoise', values: { denoise: 60, sharpness: 10 } },
  { key: 'relight', values: { relight: 50, relightAngle: PICTURE_DEFAULT_ANGLE, exposure: 5 } },
];

const SLIDERS = ['denoise', 'exposure', 'contrast', 'saturation', 'sharpness', 'relight', 'relightAngle'];
const LABELS = { relightAngle: 'pic.angle' };

function withoutZeros(values) {
  return Object.fromEntries(Object.entries(values).filter(([key, n]) => n !== 0 || key === 'relightAngle'));
}

export function FilmPicture({ value, onChange, say, expanded }) {
  const current = value && typeof value === 'object' ? value : {};
  const isEmpty = Object.keys(current).length === 0;

  const setAmount = (key, amount) => onChange(withoutZeros({ ...current, [key]: amount }));

  const readAmount = (key) => {
    const n = Number(current[key]);
    if (Number.isFinite(n)) return n;
    return key === 'relightAngle' ? PICTURE_DEFAULT_ANGLE : 0;
  };

  return (
    <details open={expanded} className="rounded-xl border border-vx-border p-3">
      <summary className="min-h-11 cursor-pointer text-sm font-bold">{say('pic.title')}</summary>
      <p className="mt-1 text-xs text-vx-fg-muted">{say('pic.hint')}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label={say('pic.presets')}>
        {picturePresets.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className={button}
            onClick={() => onChange({ ...preset.values })}
          >
            {say(`pic.preset.${preset.key}`)}
          </button>
        ))}
        <button type="button" className={button} disabled={isEmpty} onClick={() => onChange({})}>
          {say('pic.reset')}
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {SLIDERS.map((key) => {
          const [min, max] = PICTURE_LIMITS[key];
          const amount = readAmount(key);
          const isAngleOff = key === 'relightAngle' && !(readAmount('relight') > 0);
          return (
            <label key={key} className="block text-xs font-bold">
              <span className="flex justify-between gap-2">
                <span>{say(LABELS[key] || `pic.${key}`)}</span>
                <span>{amount}</span>
              </span>
              <input
                type="range"
                className={field}
                min={min}
                max={max}
                step={1}
                value={amount}
                disabled={isAngleOff}
                onChange={(event) => setAmount(key, Number(event.target.value))}
              />
            </label>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-vx-fg-muted">{say('pic.limits')}</p>
    </details>
  );
}
