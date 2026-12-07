'use client';

import { useState } from 'react';
import { MusicCreateIcon } from './MusicCreateIcon';
import {
  MUSIC_DIRECTION_CHIPS as CHIPS, MUSIC_DIRECTION_LABELS as LABELS, MUSIC_DIRECTION_OPTIONS as OPTIONS,
} from './musicStyleDirection';

export {
  buildMusicDirection, canMergeMusicStyleDirection, EMPTY_MUSIC_DIRECTION, mergeMusicStyleDirection, musicAdvancedDirectionText,
} from './musicStyleDirection';

export function MusicAdvancedDirectionFields({ value, onChange, voiceLocked = false }) {
  const [openKey, setOpenKey] = useState('');
  const visibleValue = (key) => voiceLocked && key === 'voice' ? 'Instrumental' : value?.[key] || 'Auto';
  const chipText = (key) => {
    if (!value?.[key] && !(voiceLocked && key === 'voice')) return LABELS[key];
    return key === 'tempo' ? visibleValue(key).split(' · ')[0] : visibleValue(key);
  };

  function choose(key, nextValue) {
    onChange({ ...value, [key]: nextValue });
    setOpenKey('');
  }

  function toggle(key) {
    if (voiceLocked && key === 'voice') return;
    setOpenKey((current) => current === key ? '' : key);
  }

  return (
    <section aria-labelledby="smart-direction-title">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 id="smart-direction-title" className="text-sm font-bold text-vx-fg-body">Smart direction</h3>
        <span className="text-xs text-vx-fg-faint">Optional</span>
      </div>
      <div role="group" className="flex flex-wrap justify-between gap-0.5 rounded-2xl bg-vx-base p-1" aria-label="Smart music controls">
        {CHIPS.map((key) => {
          const locked = voiceLocked && key === 'voice';
          const selected = Boolean(value?.[key]) || locked;
          return (
            <button
              key={key}
              type="button"
              aria-expanded={openKey === key}
              aria-controls={`music-${key}-choices`}
              aria-label={`${LABELS[key]}: ${visibleValue(key)}`}
              disabled={locked}
              onClick={() => toggle(key)}
              className={`flex min-h-16 min-w-12 max-w-24 flex-auto flex-col items-center gap-1 rounded-xl px-0.5 py-2 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:cursor-default ${openKey === key ? 'bg-vx-panel-raised' : 'enabled:hover:bg-vx-panel'}`}
            >
              <MusicCreateIcon name={key} className={`h-6 w-6 ${selected ? 'text-vx-accent' : 'text-vx-fg-muted'}`} />
              <span className={`line-clamp-2 max-w-full break-words text-xs leading-tight ${selected ? 'font-semibold text-vx-fg' : 'text-vx-fg-muted'}`}>{chipText(key)}</span>
            </button>
          );
        })}
      </div>

      {openKey ? (
        <div id={`music-${openKey}-choices`} role="group" aria-label={`${LABELS[openKey]} choices`} className="mt-2 flex flex-wrap gap-1 rounded-2xl bg-vx-base p-2">
          <p className="w-full px-2 pt-1 text-xs font-bold text-vx-fg-muted">{LABELS[openKey]}</p>
          {['', ...OPTIONS[openKey]].map((option) => {
            const label = option || 'Auto';
            const selected = (value?.[openKey] || '') === option;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={selected}
                onClick={() => choose(openKey, option)}
                className={`min-h-11 rounded-xl px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent ${selected ? 'bg-vx-accent text-vx-accent-ink' : 'text-vx-fg-body hover:bg-vx-panel-raised'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
