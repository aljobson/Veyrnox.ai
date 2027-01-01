'use client';

import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { CHARACTER_GROUPS } from '../_lib/character';
import { characterOptionLabel } from '../_lib/characterOptions';
import { OddlingStage } from './OddlingStage';

const VIEWS = [['face', 'app.oddlings.preview.closeUp'], ['body', 'app.oddlings.preview.fullBody']];
const MOST_NAMED = 3;
const note = 'rounded-lg bg-black/70 px-2 py-1.5 text-start text-xs leading-snug text-white';

/** The builder's live preview. Every pick redraws the character; a pick only the finished picture can show is named underneath instead. */
export function OddlingPreview({ picks, focus, onFocus, className = '' }) {
  const { t } = useI18n();
  const [status, setStatus] = useState({ picks: {}, seen: new Set(), missing: 0 });
  const [attempt, setAttempt] = useState(0);
  // Read from the figure on screen, not from a pick whose pictures are still loading.
  const later = CHARACTER_GROUPS.filter(({ id }) => status.picks[id] && !status.seen.has(id)).map(({ id }) => characterOptionLabel(id, status.picks[id]));
  const named = later.length > MOST_NAMED ? [...later.slice(0, MOST_NAMED), `+${later.length - MOST_NAMED}`] : later;
  const close = focus !== 'body';
  return (
    <section data-testid="oddling-preview" aria-label={t('app.oddlings.preview.title')} className={`isolate overflow-hidden bg-[radial-gradient(90%_70%_at_50%_38%,#6a7488,#343a48_62%,#232733)] ${className}`}>
      <h2 data-testid="oddling-title" className="sr-only">{t('app.oddlings.title')}</h2>
      <OddlingStage picks={picks} focus={focus} attempt={attempt} onStatus={setStatus} label={t('app.oddlings.preview.label')} className="absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
        <div role="status" className="pointer-events-auto max-w-[34%] lg:max-w-[48%]">
          {status.missing > 0
            ? <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`${note} min-h-11 underline`}>{t('app.oddlings.preview.missing')}</button>
            : named.length > 0 && <p className={note}>{t('app.oddlings.preview.later', { picks: named.join(', ') })}</p>}
        </div>
        <div role="group" aria-label={t('app.oddlings.preview.view')} className="pointer-events-auto flex shrink-0 flex-col rounded-2xl bg-black/70 p-1 lg:flex-row">
          {VIEWS.map(([id, key]) => { const on = (id === 'face') === close; return <button key={id} type="button" aria-pressed={on} onClick={() => onFocus(id)} className={`min-h-9 rounded-xl px-3 text-xs font-bold transition-colors pointer-coarse:min-h-11 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${on ? 'bg-white text-neutral-900' : 'text-white hover:bg-white/15'}`}>{t(key)}</button>; })}
        </div>
      </div>
    </section>
  );
}
