'use client';
import { useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { BEAT_AI_KEYS, EXAMPLE_PROMPT_KEYS } from '../../../_lib/music/beat/beatAi.mjs';
import { DOCK_FAMILIES, composeWithFamily } from '../../../_lib/music/beat/beatDockFamilies.mjs';
import { action, input } from './beatStyles';

// A floating prompt bar. It only gathers the prompt: Create opens the same priced sheet as the
// header Generate button (carrying the chosen key), so the exact price is always shown and confirmed before anything is sent.
export default function BeatPromptDock({ open, disabled = false }) {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState(''), [key, setKey] = useState(''), [family, setFamily] = useState('');
  const text = prompt.trim();
  function create() { if (text) open({ op: 'generate', prompt: composeWithFamily(text, family), key }); }
  return <section aria-label={t('app.music.beat.ui.describe.the.part')} className="sticky bottom-3 z-30 mx-auto w-full max-w-4xl space-y-2 lg:absolute lg:inset-x-4 lg:bottom-3 lg:w-auto">
    <ul className="flex gap-2 overflow-x-auto pb-1 [@media(max-height:900px)]:hidden">{EXAMPLE_PROMPT_KEYS.map(key => <li key={key} className="shrink-0">
      <button type="button" disabled={disabled} className="min-h-9 rounded-full border border-vx-border/60 bg-vx-panel px-4 text-xs font-semibold text-vx-fg-body hover:bg-vx-field/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50"
        onClick={() => setPrompt(t(key))}>{t(key)}</button></li>)}</ul>
    <form className="flex items-center gap-2 rounded-full bg-vx-panel p-2 shadow-lg shadow-black/30" onSubmit={e => { e.preventDefault(); create(); }}>
      <label className="min-w-0 flex-1"><span className="sr-only">{t('app.music.beat.ui.describe.the.part')}</span>
        <input className={`${input} w-full rounded-full border-0 bg-vx-base`} maxLength={400} disabled={disabled} value={prompt} placeholder={t(EXAMPLE_PROMPT_KEYS[0])} onChange={e => setPrompt(e.target.value)} />
      </label>
      <label className="shrink-0"><span className="sr-only">{t('app.music.beat.dock.instrument')}</span>
        <select className={`${input} rounded-full border-0 bg-vx-base px-4`} disabled={disabled} value={family} onChange={e => setFamily(e.target.value)}>
          <option value="">{`${t('app.music.beat.dock.instrument')}: ${t('app.music.beat.dock.family.custom')}`}</option>{DOCK_FAMILIES.map(f => <option key={f} value={f}>{t(`app.music.beat.dock.family.${f}`)}</option>)}</select>
      </label>
      <label className="shrink-0"><span className="sr-only">{t('app.music.beat.ui.key')}</span>
        <select className={`${input} rounded-full border-0 bg-vx-base px-4`} disabled={disabled} value={key} onChange={e => setKey(e.target.value)}>
          <option value="">{`${t('app.music.beat.ui.key')}: ${t('app.music.beat.ui.auto')}`}</option>{BEAT_AI_KEYS.map(k => <option key={k} value={k}>{k}</option>)}</select>
      </label>
      <button type="submit" className={`${action} shrink-0 rounded-full px-6`} disabled={disabled || !text}>{t('app.music.beat.ui.generate')}</button>
    </form>
  </section>;
}
