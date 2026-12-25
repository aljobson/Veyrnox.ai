'use client';

import { useId } from 'react';
import { button, field } from './motionControls.js';
import { REPAIR_DIRECTIONS, REPAIR_PRESETS, normalizeRepair } from '../_lib/filmRepair.mjs';

const BOX_FIELDS = ['x', 'y', 'width', 'height'];

export function FilmRepair({ value, onChange, say, expanded }) {
  const id = useId();
  const cfg = normalizeRepair(value);
  const update = (patch) => onChange({ ...cfg, ...patch });
  const num = (key) => (event) => update({ [key]: event.target.value });

  return (
    <details open={expanded} className="rounded-xl border border-vx-border px-3 py-2">
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold">{say('fix.title')}</summary>
      <div className="grid gap-3 pb-2">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={cfg.on} onChange={(e) => update({ on: e.target.checked })} />
          {say('fix.on')}
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => update({ ...REPAIR_PRESETS.band, on: true })}>
            {say('fix.presetBand')}
          </button>
          <button type="button" className={button} onClick={() => update({ ...REPAIR_PRESETS.box, on: true })}>
            {say('fix.presetBox')}
          </button>
          <button type="button" className={button} onClick={() => onChange({})}>
            {say('fix.reset')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {BOX_FIELDS.map((key) => (
            <label key={key} htmlFor={`${id}-${key}`} className="text-xs font-bold">
              {say(`fix.${key}`)}
              <input
                id={`${id}-${key}`}
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step={1}
                className={field}
                value={Math.round(cfg[key] * 10) / 10}
                onChange={num(key)}
              />
            </label>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label htmlFor={`${id}-feather`} className="text-xs font-bold">
            {say('fix.feather')}
            <input
              id={`${id}-feather`}
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              step={1}
              className={field}
              value={Math.round(cfg.feather)}
              onChange={num('feather')}
            />
          </label>
          <label htmlFor={`${id}-blur`} className="text-xs font-bold">
            {say('fix.blur')}
            <input
              id={`${id}-blur`}
              type="number"
              inputMode="numeric"
              min={0}
              max={12}
              step={1}
              className={field}
              value={cfg.blur}
              onChange={num('blur')}
            />
          </label>
          <label htmlFor={`${id}-direction`} className="text-xs font-bold">
            {say('fix.direction')}
            <select
              id={`${id}-direction`}
              className={field}
              value={cfg.direction}
              onChange={(e) => update({ direction: e.target.value })}
            >
              {REPAIR_DIRECTIONS.map((dir) => (
                <option key={dir} value={dir}>
                  {say(`fix.${dir}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-xs text-vx-muted" role="note">
          {say('fix.note')}
        </p>
      </div>
    </details>
  );
}
