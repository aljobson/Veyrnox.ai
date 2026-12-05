'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { BEAT_AI_KEYS, EXAMPLE_PROMPT_KEYS } from '../../../_lib/music/beat/beatAi.mjs';
<<<<<<< HEAD
import { DOCK_FAMILIES, composeWithFamily } from '../../../_lib/music/beat/beatDockFamilies.mjs';
import { action, input } from './beatStyles';
=======
import { STYLE_NAME_MAX, STYLE_TEXT_MAX, addPreset, composePrompt, readPresets, removePreset, writePresets } from '../../../_lib/music/beat/beatStylePresets.mjs';
import { action, button, input } from './beatStyles';
>>>>>>> origin/main

// A floating prompt bar. It only gathers the prompt: Create opens the same priced sheet as the
// header Generate button (carrying the chosen key and any saved style added to the prompt), so the exact price is always shown and confirmed before anything is sent.
export default function BeatPromptDock({ open, disabled = false }) {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState(''), [key, setKey] = useState(''), [family, setFamily] = useState('');
  const text = prompt.trim();
<<<<<<< HEAD
  function create() { if (text) open({ op: 'generate', prompt: composeWithFamily(text, family), key }); }
  return <section aria-label={t('app.music.beat.ui.describe.the.part')} className="sticky bottom-3 z-30 mx-auto w-full max-w-4xl space-y-2 lg:absolute lg:inset-x-4 lg:bottom-3 lg:w-auto">
    <ul className="flex gap-2 overflow-x-auto pb-1 [@media(max-height:900px)]:hidden">{EXAMPLE_PROMPT_KEYS.map(key => <li key={key} className="shrink-0">
=======
  // Saved styles live in this browser. They are read after mount so the first render matches the server's.
  const [styles, setStyles] = useState([]), [styleId, setStyleId] = useState(''), [adding, setAdding] = useState(false), [draft, setDraft] = useState({ name: '', text: '' }), [styleError, setStyleError] = useState('');
  useEffect(() => { setStyles(readPresets()); }, []);
  const chosen = styles.find(p => p.id === styleId);
  function create() { if (text) open({ op: 'generate', prompt: composePrompt(text, chosen?.text || ''), key }); }
  function save() {
    const id = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const result = addPreset(styles, { id, ...draft });
    if (!result.ok) { setStyleError(t(result.error === 'full' ? 'app.music.beat.dock.styleFull' : 'app.music.beat.dock.styleEmpty')); return; }
    const saved = writePresets(result.list);
    setStyles(result.list); setStyleId(id); setAdding(false); setDraft({ name: '', text: '' });
    setStyleError(saved ? '' : t('app.music.beat.dock.styleSaveFailed'));
  }
  function remove() { const next = removePreset(styles, styleId); setStyles(next); setStyleError(writePresets(next) ? '' : t('app.music.beat.dock.styleSaveFailed')); setStyleId(''); }
  return <section aria-label={t('app.music.beat.ui.describe.the.part')} className="sticky bottom-3 z-30 mx-auto w-full max-w-4xl space-y-2">
    <ul className="flex gap-2 overflow-x-auto pb-1">{EXAMPLE_PROMPT_KEYS.map(key => <li key={key} className="shrink-0">
>>>>>>> origin/main
      <button type="button" disabled={disabled} className="min-h-9 rounded-full border border-vx-border/60 bg-vx-panel px-4 text-xs font-semibold text-vx-fg-body hover:bg-vx-field/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-50"
        onClick={() => setPrompt(t(key))}>{t(key)}</button></li>)}</ul>
    <div className="flex flex-wrap items-center gap-2">
      <label><span className="sr-only">{t('app.music.beat.dock.style')}</span>
        <select className={`${input} min-h-9 rounded-full border-0 bg-vx-panel px-4 text-xs`} disabled={disabled} value={styleId} onChange={e => setStyleId(e.target.value)}>
          <option value="">{`${t('app.music.beat.dock.style')}: ${t('app.music.beat.dock.styleNone')}`}</option>{styles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <button type="button" disabled={disabled} className={`${button} min-h-9 bg-vx-panel px-4 py-1 text-xs`} aria-expanded={adding} onClick={() => { setAdding(value => !value); setStyleError(''); }}>{t('app.music.beat.dock.styleAdd')}</button>
      {chosen && <button type="button" disabled={disabled} className={`${button} min-h-9 bg-vx-panel px-4 py-1 text-xs`} onClick={remove}>{t('app.music.beat.dock.styleRemove')}</button>}
      {chosen && <span className="min-w-0 truncate text-xs text-vx-fg-muted">{chosen.text}</span>}
    </div>
    {!adding && styleError && <p role="alert" className="text-sm text-vx-danger">{styleError}</p>}
    {adding && <div role="group" aria-label={t('app.music.beat.dock.styleAdd')} className="flex flex-wrap items-center gap-2 rounded-2xl bg-vx-panel p-3">
      <label className="min-w-32 flex-1"><span className="sr-only">{t('app.music.beat.dock.styleName')}</span>
        <input className={`${input} w-full rounded-full border-0 bg-vx-base`} maxLength={STYLE_NAME_MAX} value={draft.name} placeholder={t('app.music.beat.dock.styleName')} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label className="min-w-48 flex-[2]"><span className="sr-only">{t('app.music.beat.dock.styleText')}</span>
        <input className={`${input} w-full rounded-full border-0 bg-vx-base`} maxLength={STYLE_TEXT_MAX} value={draft.text} placeholder={t('app.music.beat.dock.styleText')} onChange={e => setDraft({ ...draft, text: e.target.value })} /></label>
      <button type="button" className={`${action} rounded-full px-5`} onClick={save}>{t('app.music.beat.dock.styleSave')}</button>
      <button type="button" className={button} onClick={() => { setAdding(false); setStyleError(''); }}>{t('app.music.beat.dock.styleCancel')}</button>
      {styleError && <p role="alert" className="w-full text-sm text-vx-danger">{styleError}</p>}
    </div>}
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
