'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { addToDraft, NEW_CHAT, readDraft } from '../../_lib/chatLocal';
import { Modal } from '../Modal';
import { useMusicServerState } from './useMusicServerState';
import { MusicDurationField } from './MusicDurationField';
import { MusicCandidateProgress } from './MusicCandidateProgress';
import { useMusicDuration } from './useMusicDuration';
import { MusicServerCandidate } from './MusicServerCandidate';
import { MusicRecentSongs } from './MusicRecentSongs';
import { MusicTempoKeyControls, tempoKeyInvalid, tempoKeyQuoteFields } from './MusicTempoKeyControls';
import { useMusicCustomDraft } from './useMusicCustomDraft';
import { MusicSampleSeedCard } from './MusicSampleSeedCard';
import { LicensedTemplateCard } from './LicensedTemplateCard';
import { resolveInitialDescription } from '../../../../lib/licensedTrackTemplates.js';
import { MusicLyricistProfiles } from './MusicLyricistProfiles';
import { buildMusicSamplePrompt, MUSIC_SAMPLE_DIRECTION_MAX } from '../../../../lib/musicDiscover.js';
import { MUSIC_PUBLIC_DRAFT_KEY } from './MusicPublicPrompt';
import { clearMusicLyricHandoff, readMusicLyricHandoff, replaceMusicLyricSelection, writeMusicLyricHandoff } from './musicLyricHandoff';
import { MusicDescribeRestoredNotice } from './MusicDescribeRestoredNotice';
import { MusicSunoControls } from './MusicSunoControls';
import { useI18n } from '../../../../components/I18nProvider';
import { pluralKey, tOr } from '../../../../lib/i18n/translate.mjs';
import {
  capSunoText, initialSunoInstrumental, isSunoContract, SUNO_CONTROL_DEFAULTS, sunoCustomQuoteRequest, sunoCustomBlockReason, sunoCustomMissing, sunoCustomReady,
  sunoLimit, sunoSimpleQuoteRequest, sunoVoiceControls,
} from './musicSunoForm';
import {
  augmentMusicStyle, buildMusicLyricAssistantPrompt, buildMusicLyricSelectionPrompt, insertMusicStructureLabel, musicWritingReferences,
  MUSIC_LYRIC_ASSISTANT_REQUEST_MAX, MUSIC_STRUCTURE_LABELS, nextMusicPrompt,
} from './musicWriting';
import { MusicCreationModeTabs } from './MusicCreationModeTabs';
import {
  buildMusicDirection, canMergeMusicStyleDirection, EMPTY_MUSIC_DIRECTION, mergeMusicStyleDirection, MusicAdvancedDirectionFields,
} from './MusicAdvancedDirectionFields';
import { replaceMusicStyleText, splitMusicStyleDirection } from './musicStyleDirection';

function sunoError(t, code) {
  return tOr(t, `app.music.suno.err.${code}`, String(code || '').includes(' ') ? code : t('app.music.suno.err.unknown'));
}

function musicCredits(t, locale, count) {
  return t(pluralKey(t, locale, 'app.music.suno.credits', count), { count });
}

function LyricsFocusEditor({ value, onChange, maxLength, onSelectionAssistant, assistantBusy }) {
  const [open, setOpen] = useState(false);
  const [references, setReferences] = useState(null);
  const [selectionRequest, setSelectionRequest] = useState('');
  const [selectionError, setSelectionError] = useState('');
  const openButton = useRef(null);
  const editor = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    editor.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        window.setTimeout(() => openButton.current?.focus(), 0);
      }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open]);

  function close() {
    setOpen(false);
    window.setTimeout(() => openButton.current?.focus(), 0);
  }

  function insert(label) {
    onChange(insertMusicStructureLabel(value, label, maxLength));
    window.setTimeout(() => editor.current?.focus(), 0);
  }

  function findReferences() {
    const node = editor.current;
    if (!node) return;
    setReferences(musicWritingReferences(value, node.selectionStart, node.selectionEnd));
  }

  function editSelection() {
    const node = editor.current;
    if (!node || node.selectionEnd <= node.selectionStart || !value.slice(node.selectionStart, node.selectionEnd).trim()) {
      setSelectionError('Select one or more lyric lines first.');
      return;
    }
    if (!selectionRequest.trim()) return;
    setSelectionError('');
    onSelectionAssistant({ start: node.selectionStart, end: node.selectionEnd, request: selectionRequest });
  }

  return (
    <>
      <button ref={openButton} type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold">Focus lyrics</button>
      {open ? (
        <Modal onCancel={close} instant className="overflow-y-auto bg-vx-base p-4 text-vx-fg sm:p-8" aria-labelledby="lyrics-editor-title">
          <div className="mx-auto flex min-h-full max-w-5xl flex-col">
            <header className="flex flex-wrap items-start justify-between gap-4 border-b border-vx-border pb-5">
              <div><p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Private writing workspace</p><h2 id="lyrics-editor-title" className="mt-1 font-vx text-3xl font-black">Focus lyrics</h2><p className="mt-2 text-sm text-vx-fg-muted">Edits use the same revision-safe private autosave as Custom.</p></div>
              <button type="button" onClick={close} className="min-h-11 rounded-full border border-vx-border px-5 font-bold">Done</button>
            </header>
            <div className="mt-5 flex flex-wrap gap-2" aria-label="Song structure labels">
              {MUSIC_STRUCTURE_LABELS.map((label) => <button key={label} type="button" onClick={() => insert(label)} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-border-boost">{label}</button>)}
            </div>
            <div className="mt-3">
              <button type="button" onClick={findReferences} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-border-boost">Find rhyme &amp; line references</button>
            </div>
            {references ? (
              <aside aria-label="Writing references" className="mt-4 rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm">
                {references.anchor ? (
                  <>
                    <p><strong>Reference word:</strong> {references.anchor}</p>
                    <p className="mt-2 text-vx-fg-muted"><strong className="text-vx-fg">Rhymes:</strong> {references.rhymes.length ? references.rhymes.join(' · ') : 'No curated rhyme family yet—use the prompts below.'}</p>
                    <ul className="mt-3 space-y-2 text-vx-fg-muted">{references.lineStarters.map((line) => <li key={line}>{line}</li>)}</ul>
                  </>
                ) : <p role="status" className="text-vx-fg-muted">Select a word or place the cursor after one, then try again.</p>}
              </aside>
            ) : null}
            <section aria-label="Edit selected lyrics" className="mt-4 rounded-2xl border border-vx-border bg-vx-panel p-4">
              <h3 className="font-bold">Edit only the selected lines</h3>
              <p className="mt-1 text-sm text-vx-fg-muted">Select text below, describe the change, then review a replacement in Music. Surrounding lyrics cannot change.</p>
              <label className="mt-3 block text-sm font-bold">Change request<textarea value={selectionRequest} onChange={(event) => setSelectionRequest(event.target.value)} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} rows={2} className="mt-1 w-full rounded-xl border border-vx-border bg-vx-base px-3 py-2 font-normal" /></label>
              {selectionError ? <p role="alert" className="mt-2 text-sm text-vx-danger">{selectionError}</p> : null}
              <button type="button" onClick={editSelection} disabled={!selectionRequest.trim() || assistantBusy} className="mt-3 min-h-10 rounded-full border border-vx-accent px-4 text-sm font-bold disabled:opacity-40">{assistantBusy ? 'Preparing Chat draft…' : 'Edit selected lines in Chat'}</button>
            </section>
            <label className="mt-5 flex min-h-[55dvh] flex-1 flex-col">
              <span className="flex items-center justify-between gap-4 text-sm font-bold"><span>Original lyrics or structure</span><span className="font-vx-mono text-xs text-vx-fg-faint">{value.length}/{maxLength}</span></span>
              <textarea ref={editor} value={value} onChange={(event) => onChange(event.target.value)} maxLength={maxLength} placeholder={'[Verse]\nShape your own words here'} className="mt-2 min-h-[55dvh] w-full flex-1 resize-none rounded-2xl border border-vx-border-boost bg-vx-panel px-5 py-4 font-vx-mono text-base leading-8 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
            </label>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function SunoSimpleFields({ describeRestored, setDescribeRestored, entitlements, model, modelId, setModelId, description, setDescription, sampleSeed, sampleMix, onRemoveSample, instrumental, setInstrumental, quote, busy, clearQuote, reviewQuote, confirmQuote, canQuote, hasSharedSlot }) {
  const { t, locale } = useI18n();
  const promptMax = sunoLimit(model, 'prompt');
  const [direction, setDirection] = useState(EMPTY_MUSIC_DIRECTION);
  const directedPrompt = buildMusicDirection(description, direction, promptMax);

  useEffect(() => {
    if (model?.instrumental_only && !instrumental) setInstrumental(true);
  }, [instrumental, model, setInstrumental]);

  async function review(event) {
    event.preventDefault();
    if (!canQuote) return;
    await reviewQuote(sunoSimpleQuoteRequest({ model, prompt: directedPrompt, instrumental }));
  }

  function updateDirection(next) {
    const voiceChanged = next.voice !== direction.voice;
    setDirection(next);
    if (voiceChanged) {
      if (next.voice === 'Instrumental') setInstrumental(true);
      else setInstrumental(Boolean(model?.instrumental_only));
    }
    clearQuote();
  }

  function startFresh() {
    setDescription('');
    setDirection(EMPTY_MUSIC_DIRECTION);
    setInstrumental(initialSunoInstrumental(model));
    setDescribeRestored(false);
    clearQuote();
  }

  return (
    <>
      {describeRestored ? <MusicDescribeRestoredNotice onStartFresh={startFresh} /> : null}
      <MusicSampleSeedCard seed={sampleSeed} mix={sampleMix} onRemove={onRemoveSample} />
      {(entitlements?.models || []).length > 1 ? <fieldset>
        <legend className="sr-only text-sm font-bold text-vx-fg-body sm:not-sr-only">{t('app.music.suno.offer')}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(entitlements?.models || []).map((item) => <button key={item.id} type="button" aria-pressed={(model?.id || modelId) === item.id} disabled={item.available === false} onClick={() => { setModelId(item.id); setInstrumental(Boolean(item.instrumental_only) || direction.voice === 'Instrumental'); clearQuote(); }} className={`min-h-11 rounded-xl px-3 text-sm font-bold disabled:opacity-40 ${(model?.id || modelId) === item.id ? 'bg-vx-panel-raised text-vx-fg' : 'text-vx-fg-muted hover:bg-vx-base'}`}>{item.name}</button>)}
        </div>
      </fieldset> : null}
      <div>
        <label htmlFor="music-brief" className="flex items-center justify-between gap-3 text-sm font-bold text-vx-fg-body"><span>{t('app.music.suno.brief')}</span><span aria-live="polite" className="font-vx-mono text-xs font-normal text-vx-fg-faint">{Array.from(description).length}/{promptMax}</span></label>
        <div className="mt-2 rounded-2xl border border-vx-border-boost bg-vx-base focus-within:border-vx-accent focus-within:ring-2 focus-within:ring-vx-accent">
          <textarea id="music-brief" value={description} onChange={(event) => { setDescription(capSunoText(event.target.value, promptMax)); clearQuote(); }} rows={8} className="block w-full resize-y bg-transparent px-4 py-3 leading-6 text-vx-fg focus:outline-none" />
          <label className="flex min-h-11 items-center justify-between gap-4 border-t border-vx-border px-4 text-sm font-bold text-vx-fg-body">
            <span>{t('app.music.suno.instrumental')}</span>
            <input type="checkbox" checked={instrumental} disabled={model?.instrumental_only} onChange={(event) => { const checked = event.target.checked; setInstrumental(checked); setDirection((current) => ({ ...current, voice: checked ? 'Instrumental' : '' })); clearQuote(); }} className="h-5 w-5 accent-vx-accent" />
          </label>
        </div>
      </div>
      <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} voiceLocked={model?.instrumental_only} />
      <div className="sticky bottom-0 z-10 -mx-4 space-y-3 border-t border-vx-border bg-vx-panel px-4 py-3 sm:-mx-5 sm:px-5">
        {quote?.mode === 'simple' ? <section aria-label={t('app.music.suno.reviewPrice')} className="rounded-2xl bg-vx-base p-4">
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3"><span>1 track</span><strong className="font-vx-mono">{musicCredits(t, locale, quote.list_credits ?? quote.total_credits)}</strong></div>
            <p className="font-vx-mono text-vx-money">{t('app.music.suno.payable', { credits: musicCredits(t, locale, quote.total_credits) })}</p>
          </div>
        </section> : null}
        {quote?.mode === 'simple'
          ? <button type="button" onClick={() => confirmQuote()} disabled={!quote.affordable || Boolean(busy) || !hasSharedSlot} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'confirming' ? t('app.music.suno.sending') : t('app.music.suno.sendWithCredits', { credits: musicCredits(t, locale, quote.total_credits) })}</button>
          : <button type="button" onClick={review} disabled={!canQuote} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'quoting' ? t('app.music.suno.quoting') : t('app.music.suno.reviewPrice')}</button>}
      </div>
    </>
  );
}

function SunoCustomDraftFields({ custom, entitlements, quote, busy, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, hasSharedSlot }) {
  const { t, locale } = useI18n();
  const model = entitlements?.models?.find((item) => item.provider_contract === 'crun-suno-v1' && item.generation_modes?.includes('custom'));
  const [controls, setControls] = useState(SUNO_CONTROL_DEFAULTS);
  const [directionError, setDirectionError] = useState('');
  // The saved style carries the Smart Direction suffix; the chips show it and the style box shows only the user's words.
  const style = splitMusicStyleDirection(custom.draft.styles);
  const direction = style.direction;
  const [voiceSynced, setVoiceSynced] = useState(false);
  if (custom.loaded && !voiceSynced) {
    setVoiceSynced(true);
    if (direction.voice) setControls((current) => ({ ...current, ...sunoVoiceControls(direction.voice) }));
  }

  useEffect(() => {
    if (custom.loaded && model?.id && custom.draft.model_id !== model.id) custom.update('model_id', model.id);
  }, [custom, model]);

  useEffect(() => { clearQuote(); }, [clearQuote, custom.draft.lyrics, custom.draft.styles, custom.draft.title, controls]);

  function updateControl(field, value) {
    setControls((current) => ({ ...current, [field]: value }));
  }

  function updateDirection(next) {
    if (!canMergeMusicStyleDirection(custom.draft.styles, next, sunoLimit(model, 'styles'))) {
      setDirectionError('Your saved style direction is full. Shorten it before adding another Smart Direction choice.');
      return;
    }
    const voiceChanged = next.voice !== direction.voice;
    setDirectionError('');
    custom.update('styles', mergeMusicStyleDirection(custom.draft.styles, next, sunoLimit(model, 'styles')));
    if (voiceChanged) setControls((current) => ({ ...current, ...sunoVoiceControls(next.voice) }));
    clearQuote();
  }

  function updateDraft(field, value) {
    if (field !== 'styles') return custom.update(field, value);
    return custom.update('styles', (current) => replaceMusicStyleText(current, value, sunoLimit(model, 'styles') ?? Infinity));
  }

  function startFresh() {
    custom.clearDraft();
    setControls(SUNO_CONTROL_DEFAULTS);
    setDirectionError('');
    clearQuote();
  }

  async function refreshQuoteRequest(freshEntitlements) {
    const serverDraft = await custom.refresh(false);
    const activeModel = freshEntitlements?.models?.find((item) => item.id === serverDraft?.model_id
      && isSunoContract(item) && item.generation_modes?.includes('custom') && item.available !== false);
    return serverDraft && activeModel
      ? sunoCustomQuoteRequest({ model: activeModel, draft: serverDraft, controls })
      : null;
  }

  async function review() {
    if (!sunoCustomReady({ model, draft: custom.draft, controls }) || busy || custom.status === 'saving') return;
    if (custom.draft.provider_contract !== model.provider_contract) {
      await custom.refresh();
      return;
    }
    const startedAt = quoteRevisionNow();
    const saved = custom.dirty || !custom.draft.id ? await custom.saveNow() : custom.draft;
    if (!saved) return;
    await reviewQuote(sunoCustomQuoteRequest({ model, draft: saved, controls }), startedAt, refreshQuoteRequest);
  }

  if (!custom.loaded) return <div aria-busy="true" className="space-y-3"><div className="vx-shimmer h-48 rounded-2xl bg-vx-base"/><div className="vx-shimmer h-12 rounded-xl bg-vx-base"/></div>;
  const blockReason = sunoCustomBlockReason(model);
  if (blockReason) return <p role="status" className="rounded-2xl border border-vx-border bg-vx-base p-4 text-sm text-vx-fg-muted">{t(`app.music.suno.hint.${blockReason}`)}</p>;

  const ready = sunoCustomReady({ model, draft: custom.draft, controls }) && hasSharedSlot && !custom.conflict;
  const missing = sunoCustomMissing({ model, draft: custom.draft, controls });
  return (
    <>
      {custom.restored ? <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-vx-border bg-vx-base p-3 text-sm text-vx-fg-body">
        <span>{t('app.music.suno.draftRestored')}</span>
        <button type="button" onClick={startFresh} disabled={Boolean(custom.conflict)} className="min-h-11 rounded-full border border-vx-border-boost px-4 text-sm font-bold text-vx-fg hover:border-vx-accent disabled:opacity-40 disabled:hover:border-vx-border-boost">{t('app.music.suno.startFresh')}</button>
      </div> : null}
      {custom.notice ? <p role="status" className="rounded-xl border border-vx-accent/40 bg-vx-accent/[0.06] p-3 text-sm text-vx-fg-body">{t(`app.music.suno.${custom.notice}`)}</p> : null}
      {custom.previousText ? <button type="button" onClick={custom.copyPreviousText} className="min-h-11 rounded-full border border-vx-accent px-4 text-sm font-bold">{t('app.music.suno.copyPreviousText')}</button> : null}
      <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} />
      {directionError ? <p role="alert" className="text-sm text-vx-danger">{directionError}</p> : null}
      <MusicSunoControls model={model} draft={{ ...custom.draft, styles: style.text }} updateDraft={updateDraft} controls={controls} updateControl={updateControl} showVocalGender={false}
        lyricsFooter={<label className="flex min-h-11 items-center justify-between gap-4 text-sm font-bold text-vx-fg-body">
          <span>{t('app.music.suno.instrumental')}</span>
          <input type="checkbox" checked={controls.instrumental} onChange={(event) => updateDirection({ ...direction, voice: event.target.checked ? 'Instrumental' : '' })} className="h-5 w-5 accent-vx-accent" />
        </label>} />
      <div aria-live="polite" className="rounded-xl border border-vx-border bg-vx-base p-3 text-sm text-vx-fg-muted">
        {custom.status === 'saving' ? t('app.music.suno.savingDraft') : custom.status === 'saved' ? t('app.music.suno.savedRevision', { count: custom.draft.revision }) : custom.status === 'conflict' ? t('app.music.suno.draftConflict') : custom.status === 'error' ? sunoError(t, custom.error) : t('app.music.suno.changesSave')}
      </div>
      {custom.conflict ? <div className="flex flex-wrap gap-2"><button type="button" onClick={custom.loadNewer} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold">{t('app.music.suno.useServer')}</button><button type="button" onClick={custom.keepMine} className="min-h-11 rounded-full border border-vx-accent px-4 text-sm font-bold">{t('app.music.suno.keepMine')}</button></div> : null}
      <div className="sticky bottom-0 z-10 -mx-4 space-y-3 border-t border-vx-border bg-vx-panel px-4 py-3 sm:-mx-5 sm:px-5">
        {quote?.mode === 'custom' ? <div className="space-y-2 rounded-xl border border-vx-border-boost p-3 text-sm">
          <div><span>1 track</span><strong className="float-right font-vx-mono">{musicCredits(t, locale, quote.list_credits ?? quote.total_credits)}</strong></div>
          <p className="font-vx-mono text-vx-money">{t('app.music.suno.payable', { credits: musicCredits(t, locale, quote.total_credits) })}</p>
        </div> : null}
        {quote?.mode === 'custom'
          ? <button type="button" onClick={() => confirmQuote({ title: custom.draft.title.trim(), onContractStale: refreshQuoteRequest })} disabled={!quote.affordable || Boolean(busy) || !hasSharedSlot} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'confirming' ? t('app.music.suno.sending') : t('app.music.suno.sendWithCredits', { credits: musicCredits(t, locale, quote.total_credits) })}</button>
          : <button type="button" onClick={review} disabled={!ready || Boolean(busy)} aria-describedby={missing ? 'suno-custom-missing' : undefined} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'quoting' ? t('app.music.suno.quoting') : t('app.music.suno.reviewPrice')}</button>}
        {quote?.mode !== 'custom' && missing ? <p id="suno-custom-missing" className="text-sm text-vx-fg-muted">{t(`app.music.suno.hint.${missing}`)}</p> : null}
      </div>
    </>
  );
}

function CustomDraftFields({ custom, entitlements, quote, busy, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, hasSharedSlot }) {
  const { t } = useI18n();
  const [assistantRequest, setAssistantRequest] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState('');
  const [lyricHandoff, setLyricHandoff] = useState(null);
  const [lyricistProfileId, setLyricistProfileId] = useState('');
  const [instrumental, setInstrumental] = useState(false);
  const [directionError, setDirectionError] = useState('');
  const style = splitMusicStyleDirection(custom.draft.styles);
  const direction = style.direction;
  const [voiceSynced, setVoiceSynced] = useState(false);
  if (custom.loaded && !voiceSynced) {
    setVoiceSynced(true);
    if (direction.voice) setInstrumental(direction.voice === 'Instrumental');
  }
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');
  const limits = entitlements?.custom_drafts || { lyrics_max: 3000, styles_max: 500, title_max: 80 };
  const selectedModel = entitlements?.models?.find((item) => item.id === custom.draft.model_id) || entitlements?.models?.[0];
  const availableCustomModel = entitlements?.models?.find((item) => item.generation_modes?.includes('custom') && item.available !== false);
  const controls = selectedModel?.controls || {};
  const [durationSeconds, setDurationSeconds] = useMusicDuration(controls.duration_seconds, clearQuote);
  const customSupported = selectedModel?.generation_modes?.includes('custom') && selectedModel?.available !== false;
  const canQuoteCustom = Boolean(customSupported && custom.draft.styles.trim()
    && (instrumental || (custom.draft.lyrics.trim() && rightsConfirmed))
    && hasSharedSlot && !busy && !custom.conflict && custom.status !== 'saving');

  useEffect(() => {
    clearQuote();
  }, [clearQuote, custom.draft.lyrics, custom.draft.styles, custom.draft.title, custom.draft.model_id]);

  useEffect(() => {
    if (!custom.loaded) return;
    const userId = getStoredUserId();
    let storage = null;
    try { storage = window.sessionStorage; } catch {}
    const context = readMusicLyricHandoff(storage, userId);
    setLyricHandoff(context?.proposal ? context : null);
  }, [custom.loaded]);
  if (!custom.loaded && (custom.status === 'loading' || custom.status === 'idle')) {
    return <div aria-busy="true" className="space-y-3"><div className="vx-shimmer h-48 rounded-2xl bg-vx-base"/><div className="vx-shimmer h-12 rounded-xl bg-vx-base"/><div className="vx-shimmer h-12 rounded-xl bg-vx-base"/></div>;
  }
  if (custom.loadFailed) {
    return (
      <section role="alert" className="rounded-2xl border border-vx-danger/50 bg-vx-danger/10 p-5 text-sm text-vx-fg-body">
        <p className="font-bold text-vx-danger">Draft unavailable</p>
        <p className="mt-2">{sunoError(t, custom.error)}</p>
        <button type="button" onClick={custom.retry} className="mt-4 min-h-10 rounded-full border border-vx-danger px-4 font-bold text-vx-danger">Retry draft load</button>
      </section>
    );
  }
  const previousTextAction = custom.previousText ? <button type="button" onClick={custom.copyPreviousText} className="min-h-10 rounded-full border border-vx-accent px-4 text-sm font-bold">{t('app.music.suno.copyPreviousText')}</button> : null;

  async function launchLyricAssistant({ request, prompt, selection = null }) {
    if (!prompt) return;
    setAssistantBusy(true);
    setAssistantError('');
    let sourceDraft = custom.draft;
    if (custom.dirty) {
      sourceDraft = await custom.saveNow();
      if (!sourceDraft) {
        setAssistantBusy(false);
        setAssistantError('Save the private draft before opening Chat. Your text remains here.');
        return;
      }
    }
    const userId = getStoredUserId();
    let storage = null; let handoffStorage = null;
    try { storage = window.localStorage; handoffStorage = window.sessionStorage; } catch {}
    if (!userId || !storage || !handoffStorage) {
      setAssistantBusy(false);
      setAssistantError('Sign in again before opening the lyric assistant. Nothing was sent.');
      return;
    }
    if (!writeMusicLyricHandoff(handoffStorage, {
      userId,
      sourceRevision: sourceDraft.revision,
      sourceLyrics: sourceDraft.lyrics,
      request,
      profileId: lyricistProfileId,
      selection,
    })) {
      setAssistantBusy(false);
      setAssistantError('This browser could not prepare a private return path. Nothing was sent.');
      return;
    }
    addToDraft(storage, userId, NEW_CHAT, prompt);
    if (!readDraft(storage, userId, NEW_CHAT).includes(prompt)) {
      clearMusicLyricHandoff(handoffStorage);
      setAssistantBusy(false);
      setAssistantError('This browser could not prepare the Chat draft. Nothing was sent.');
      return;
    }
    window.location.assign('/app/chat?from=music');
  }

  function openLyricAssistant() {
    return launchLyricAssistant({
      request: assistantRequest,
      prompt: buildMusicLyricAssistantPrompt({ lyrics: custom.draft.lyrics, request: assistantRequest }),
    });
  }

  function openSelectionAssistant(selection) {
    return launchLyricAssistant({
      request: selection.request,
      prompt: buildMusicLyricSelectionPrompt({ lyrics: custom.draft.lyrics, selectionStart: selection.start, selectionEnd: selection.end, request: selection.request }),
      selection,
    });
  }

  function discardLyricProposal() {
    let storage = null;
    try { storage = window.sessionStorage; } catch {}
    clearMusicLyricHandoff(storage);
    setLyricHandoff(null);
  }

  function applyLyricProposal() {
    if (!lyricHandoff?.proposal) return;
    const next = lyricHandoff.mode === 'selection'
      ? replaceMusicLyricSelection(custom.draft.lyrics, lyricHandoff.selection_start, lyricHandoff.selection_end, lyricHandoff.proposal, limits.lyrics_max)
      : lyricHandoff.proposal;
    if (!next || (lyricHandoff.mode === 'selection' && custom.draft.lyrics !== lyricHandoff.source_lyrics)) return;
    custom.update('lyrics', next);
    discardLyricProposal();
  }

  async function reviewCustomQuote() {
    if (!canQuoteCustom) return;
    setGenerationError('');
    const startedAt = quoteRevisionNow();
    const saved = await custom.saveNow();
    if (!saved) {
      setGenerationError('Save the current private draft before reviewing its generation quote.');
      return;
    }
    await reviewQuote({
      mode: 'custom', draft_revision: saved.revision,
      provider_contract: selectedModel?.provider_contract,
      draft_id: saved.id,
      instrumental, rights_confirmed: instrumental ? false : true,
      duration_seconds: durationSeconds,
    }, startedAt);
  }

  async function openPlans(event) {
    event.preventDefault();
    if (upgradeBusy || custom.conflict) return;
    setUpgradeBusy(true);
    setUpgradeError('');
    try {
      if (custom.dirty || custom.status !== 'saved') {
        const saved = await custom.saveBeforeLeave();
        if (!saved) {
          setUpgradeError('Save the private draft before comparing plans. Your text remains here.');
          return;
        }
      }
      window.location.assign('/app/credits#credit-subscriptions');
    } finally {
      setUpgradeBusy(false);
    }
  }

  function updateDirection(next) {
    if (!canMergeMusicStyleDirection(custom.draft.styles, next, limits.styles_max)) {
      setDirectionError('Your saved style direction is full. Shorten it before adding another Smart Direction choice.');
      return;
    }
    const voiceChanged = next.voice !== direction.voice;
    setDirectionError('');
    custom.update('styles', mergeMusicStyleDirection(custom.draft.styles, next, limits.styles_max));
    if (voiceChanged) setInstrumental(next.voice === 'Instrumental');
    clearQuote();
  }

  return (
    <>
      <LyricsFocusEditor value={custom.draft.lyrics} onChange={(value) => custom.update('lyrics', value)} maxLength={limits.lyrics_max} onSelectionAssistant={openSelectionAssistant} assistantBusy={assistantBusy} />
      <label className="block">
        <span className="flex items-center justify-between text-sm font-bold text-vx-fg-body"><span>Original lyrics or structure</span><span className="font-vx-mono text-xs text-vx-fg-faint">{custom.draft.lyrics.length}/{limits.lyrics_max}</span></span>
        <textarea value={custom.draft.lyrics} onChange={(event) => custom.update('lyrics', event.target.value)} maxLength={limits.lyrics_max} rows={10} placeholder={'[Verse]\nShape your own words here'} className="mt-2 w-full resize-y rounded-2xl border border-vx-border-boost bg-vx-base px-4 py-3 font-vx-mono text-sm leading-6 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
      </label>
      <MusicLyricistProfiles selectedId={lyricistProfileId} onSelect={setLyricistProfileId} />
      <section aria-label="Lyric assistant" className="rounded-2xl border border-vx-border bg-vx-base p-4">
        <div className="flex items-start justify-between gap-3">
          <div><h3 className="font-bold text-vx-fg">Co-write in Chat</h3><p className="mt-1 text-xs leading-5 text-vx-fg-muted">Your current revision is saved first. Chat opens with an unsent request; choose a model, review its exact per-reply price, then decide whether to send.</p></div>
          <span className="shrink-0 rounded-full border border-vx-border px-2 py-1 font-vx-mono text-[10px] uppercase text-vx-fg-muted">No auto-send</span>
        </div>
        <label className="mt-4 block text-sm font-bold text-vx-fg-body">
          What should Chat help with?
          <textarea value={assistantRequest} onChange={(event) => setAssistantRequest(event.target.value)} maxLength={MUSIC_LYRIC_ASSISTANT_REQUEST_MAX} rows={3} placeholder="Tighten the chorus, keep the harbour image, and make the final line more hopeful" className="mt-2 w-full resize-y rounded-xl border border-vx-border-boost bg-vx-panel px-3 py-2 font-normal text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
          <span className="mt-1 block text-right font-vx-mono text-xs font-normal text-vx-fg-faint">{assistantRequest.length}/{MUSIC_LYRIC_ASSISTANT_REQUEST_MAX}</span>
        </label>
        {assistantError ? <p role="alert" className="mt-3 text-sm text-vx-danger">{assistantError}</p> : null}
        <button type="button" onClick={openLyricAssistant} disabled={!assistantRequest.trim() || assistantBusy || custom.status === 'saving' || custom.status === 'error' || Boolean(custom.conflict)} className="mt-3 min-h-11 w-full rounded-full border border-vx-accent px-4 text-sm font-bold text-vx-fg disabled:cursor-not-allowed disabled:opacity-40">{assistantBusy ? 'Preparing private Chat draft…' : 'Open lyric assistant in Chat'}</button>
      </section>
      {lyricHandoff?.proposal ? (
        <section aria-label="Review assistant lyrics" className="rounded-2xl border border-vx-accent bg-vx-accent/[0.06] p-4">
          <p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Returned from Chat</p>
          <h3 className="mt-1 font-vx text-xl font-black">{lyricHandoff.mode === 'selection' ? 'Review the selected-line replacement.' : 'Review before replacing your draft.'}</h3>
          {custom.draft.lyrics !== lyricHandoff.source_lyrics ? <p role="status" className="mt-2 text-sm text-vx-danger">Your Music draft changed after this Chat request. {lyricHandoff.mode === 'selection' ? 'The captured range may have moved, so this replacement cannot apply.' : 'Compare carefully; Apply uses the current revision-safe save path.'}</p> : <p className="mt-2 text-sm text-vx-fg-muted">Nothing has changed yet. Applying creates a normal unsaved Music revision for review and autosave.</p>}
          <label className="mt-4 block text-sm font-bold text-vx-fg-body">{lyricHandoff.mode === 'selection' ? 'Replacement lines' : 'Assistant proposal'}
            <textarea readOnly value={lyricHandoff.proposal} rows={10} className="mt-2 w-full resize-y rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-vx-mono text-sm leading-6 text-vx-fg" />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={applyLyricProposal} disabled={lyricHandoff.mode === 'selection' && custom.draft.lyrics !== lyricHandoff.source_lyrics} className="min-h-10 rounded-full bg-vx-accent px-4 text-sm font-bold text-vx-accent-ink disabled:opacity-40">{lyricHandoff.mode === 'selection' ? 'Apply selected-line replacement' : 'Apply assistant draft'}</button>
            <button type="button" onClick={discardLyricProposal} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold">Discard</button>
          </div>
        </section>
      ) : null}
      <label className="block text-sm font-bold text-vx-fg-body">
        Style direction
        <textarea value={style.text} onChange={(event) => { const text = event.target.value; custom.update('styles', (current) => replaceMusicStyleText(current, text, limits.styles_max)); }} maxLength={limits.styles_max} rows={3} placeholder="Warm piano, restrained percussion, 84 bpm" className="mt-2 w-full resize-y rounded-xl border border-vx-border-boost bg-vx-base px-4 py-3 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
        <span className="mt-1 block text-right font-vx-mono text-xs font-normal text-vx-fg-faint">{custom.draft.styles.length}/{limits.styles_max}</span>
      </label>
      <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} />
      {directionError ? <p role="alert" className="text-sm text-vx-danger">{directionError}</p> : null}
      <button type="button" onClick={() => custom.update('styles', (current) => replaceMusicStyleText(current, augmentMusicStyle(splitMusicStyleDirection(current).text, limits.styles_max), limits.styles_max))} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold hover:border-vx-border-boost">Expand style direction</button>
      <label className="block text-sm font-bold text-vx-fg-body">
        Working title <span className="font-normal text-vx-fg-muted">(optional)</span>
        <input value={custom.draft.title} onChange={(event) => custom.update('title', event.target.value)} maxLength={limits.title_max} placeholder="Harbour Frame" className="mt-2 min-h-12 w-full rounded-xl border border-vx-border-boost bg-vx-base px-4 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
      </label>
      <fieldset>
        <legend className="text-sm font-bold text-vx-fg-body">Draft target</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {(entitlements?.models || []).map((item) => {
            const disabled = !item.generation_modes?.includes('custom') || item.available === false;
            const selected = (selectedModel?.id || custom.draft.model_id) === item.id;
            return <button key={item.id} type="button" aria-pressed={selected} disabled={disabled} onClick={() => { custom.update('model_id', item.id); clearQuote(); }} className={`min-h-11 rounded-full border px-4 text-sm font-bold disabled:opacity-40 ${selected ? 'border-vx-accent bg-vx-accent text-vx-accent-ink' : 'border-vx-border bg-vx-base text-vx-fg-body hover:border-vx-border-boost'}`}>{item.name}</button>;
          })}
          {!entitlements?.models?.length ? <span className="text-sm text-vx-fg-muted">No verified model available</span> : null}
        </div>
      </fieldset>

      <section aria-label="Selected model capabilities" className="rounded-2xl border border-vx-border bg-vx-base p-4 text-sm">
        <div className="flex items-center justify-between gap-3"><strong>{selectedModel?.name || 'No model selected'}</strong><span className="font-vx-mono text-xs text-vx-fg-muted">Catalog verified</span></div>
        <ul className="mt-3 space-y-2 text-vx-fg-muted">
          <li>Prompt direction: {controls.description ? 'supported' : 'unavailable'}</li>
          <li>Instrumental generation: {controls.instrumental === 'required' ? 'required' : 'capability dependent'}</li>
          <li>Lyrics and style generation: {controls.lyrics && controls.styles ? 'supported' : 'draft only'}</li>
        </ul>
      </section>

      {custom.conflict ? (
        <section role="alert" className="rounded-2xl border border-vx-danger/50 bg-vx-danger/10 p-4 text-sm text-vx-fg-body">
          <p className="font-bold text-vx-danger">A newer server draft exists.</p>
          <p className="mt-2">The same field changed in both tabs. Both versions remain available below until you choose.</p>
          <div className="mt-4 space-y-4">
            {custom.conflict.overlap.map((field) => {
              const label = field === 'model_id' ? 'draft target' : field;
              return (
                <div key={field} className="rounded-xl border border-vx-border bg-vx-base p-3">
                  <p className="font-bold capitalize">Conflict in {label}</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-bold text-vx-fg-muted">Your {label}
                      <textarea aria-label={`Your ${label}`} readOnly value={custom.conflict.local[field]} rows={field === 'lyrics' ? 4 : 2} className="mt-1 w-full resize-y rounded-lg border border-vx-border bg-vx-panel p-2 font-vx-mono text-xs text-vx-fg" />
                    </label>
                    <label className="text-xs font-bold text-vx-fg-muted">Server {label}
                      <textarea aria-label={`Server ${label}`} readOnly value={custom.conflict.server[field]} rows={field === 'lyrics' ? 4 : 2} className="mt-1 w-full resize-y rounded-lg border border-vx-border bg-vx-panel p-2 font-vx-mono text-xs text-vx-fg" />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={custom.loadNewer} className="min-h-10 rounded-full border border-vx-border px-4 font-bold">Use server version</button>
            <button type="button" onClick={custom.keepMine} className="min-h-10 rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink">Keep my version</button>
          </div>
        </section>
      ) : null}
      {previousTextAction}

      <div className="rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-4">
        <div aria-live="polite" className="text-sm text-vx-fg-body">
          {custom.status === 'saving' ? 'Saving private draft…' : null}
          {custom.status === 'unsaved' ? 'Unsaved changes — autosave is waiting.' : null}
          {custom.status === 'saved' ? `Saved privately · revision ${custom.draft.revision}` : null}
          {custom.status === 'error' ? sunoError(t, custom.error) : null}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={custom.saveNow} disabled={!custom.dirty || custom.status === 'saving' || Boolean(custom.conflict)} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-40">Save now</button>
          {custom.status === 'error' ? <button type="button" onClick={custom.retry} className="min-h-10 rounded-full border border-vx-danger px-4 text-sm font-bold text-vx-danger">Retry save</button> : null}
        </div>
      </div>

      {customSupported ? (
        <section aria-label="Custom generation" className="space-y-4 rounded-2xl border border-vx-border bg-vx-base p-4">
          <label className="flex min-h-12 items-start justify-between gap-4 rounded-xl border border-vx-border px-3 py-3 text-sm text-vx-fg-body">
            <span><strong className="block">Instrumental</strong><span className="mt-1 block text-vx-fg-muted">Use the saved style direction without sending draft lyrics.</span></span>
            <input aria-label="Create an instrumental" type="checkbox" checked={instrumental} onChange={(event) => { setInstrumental(event.target.checked); setRightsConfirmed(false); clearQuote(); }} className="mt-1 h-5 w-5 shrink-0 accent-vx-accent" />
          </label>
          <MusicDurationField id="custom-music-duration" ariaLabel="Custom song duration" value={durationSeconds} onChange={(event) => { setDurationSeconds(Number(event.target.value)); clearQuote(); }} bounds={controls.duration_seconds} blockSeconds={controls.duration_price_block_seconds} />
          {!instrumental ? (
            <label className="flex items-start gap-3 text-sm text-vx-fg-body">
              <input type="checkbox" checked={rightsConfirmed} onChange={(event) => { setRightsConfirmed(event.target.checked); clearQuote(); }} className="mt-1 h-5 w-5 shrink-0 accent-vx-accent" />
              <span><strong>I wrote these lyrics or have permission to use them.</strong><span className="mt-1 block text-vx-fg-muted">This attestation is frozen with the exact saved draft revision used for generation.</span></span>
            </label>
          ) : <p className="text-sm text-vx-fg-muted">{selectedModel?.name || 'Veyrnox Music Pro'} receives <span className="font-vx-mono">[Instrumental]</span>; the saved lyrics stay in your private draft and are not sent with this track.</p>}
          {generationError ? <p role="alert" className="text-sm text-vx-danger">{generationError}</p> : null}
          {quote?.mode === 'custom' ? (
            <div className="rounded-xl border border-vx-border-boost p-3 text-sm"><span>1 track</span><strong className="float-right font-vx-mono text-vx-money">{quote.total_credits} credits</strong></div>
          ) : null}
          {quote?.mode === 'custom' ? (
            <button type="button" onClick={() => confirmQuote({ title: custom.draft.title.trim() })} disabled={!quote.affordable || Boolean(busy) || !hasSharedSlot} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'confirming' ? 'Confirming one track…' : `Create ${instrumental ? 'instrumental' : 'lyric'} track · ${quote.total_credits} cr`}</button>
          ) : (
            <button type="button" onClick={reviewCustomQuote} disabled={!canQuoteCustom} className="min-h-12 w-full rounded-full bg-vx-accent px-5 font-extrabold text-vx-accent-ink disabled:opacity-40">{busy === 'quoting' ? 'Reviewing live price…' : 'Review Custom quote'}</button>
          )}
          <p className="text-center text-xs text-vx-fg-faint">The saved revision and selected vocal mode are frozen into the quote. Credits move only after confirmation.</p>
        </section>
      ) : (
        <section aria-label="Custom generation availability" className="rounded-2xl border border-vx-border bg-vx-base p-4 sm:p-5">
          <p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-money">Writing workspace ready</p>
          <h3 className="mt-2 font-vx text-xl font-black">{availableCustomModel ? 'Custom generation is already available.' : 'Custom generation is unavailable right now.'}</h3>
          <p className="mt-2 text-sm leading-6 text-vx-fg-muted">
            {availableCustomModel
              ? `Switch this draft to ${availableCustomModel.name} to review its exact quote and create one private track.`
              : 'Lyrics, style direction, titles, private revisions and the Chat handoff above still work. Your account or the verified provider may not currently support a Custom-ready model.'}
          </p>
          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-xl border border-vx-border px-3 py-3"><strong className="block text-vx-fg">1. Write</strong><span className="mt-1 block text-vx-fg-muted">Shape lyrics and structure.</span></div>
            <div className="rounded-xl border border-vx-border px-3 py-3"><strong className="block text-vx-fg">2. Save</strong><span className="mt-1 block text-vx-fg-muted">Keep a private revision.</span></div>
            <div className="rounded-xl border border-vx-border px-3 py-3"><strong className="block text-vx-fg">3. Generate</strong><span className="mt-1 block text-vx-fg-muted">Unlock quote and track creation.</span></div>
          </div>
          {availableCustomModel ? (
            <button type="button" onClick={() => custom.update('model_id', availableCustomModel.id)} className="vx-press mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover">Use {availableCustomModel.name}</button>
          ) : (
            <Link href="/app/credits#credit-subscriptions" onClick={openPlans} aria-disabled={upgradeBusy || Boolean(custom.conflict)} className="vx-press mt-4 inline-flex min-h-11 items-center justify-center rounded-full bg-vx-accent px-5 text-sm font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover aria-disabled:pointer-events-none aria-disabled:opacity-40">
              {upgradeBusy ? 'Saving before leaving…' : 'View plans and availability'}
            </Link>
          )}
          {upgradeError ? <p role="alert" className="mt-3 text-sm text-vx-danger">{upgradeError}</p> : null}
          <p className="mt-3 text-xs leading-5 text-vx-fg-faint">Nothing is quoted, sent to a provider or charged while you draft.</p>
        </section>
      )}
    </>
  );
}

// Being signed out is not a failure: these codes get a neutral notice with Sign in instead of the error banner.
const SIGN_IN_CODES = new Set(['no_token', 'unauthenticated']);

export function MusicServerStudio({ sampleSeed = null, sampleMix = null, licensedTemplate = null, challengeSeed = null }) {
  const { t, locale } = useI18n();
  const challengePrompt = challengeSeed ? t(challengeSeed.prompt_key) : '';
  const challengeTitle = challengeSeed ? t(challengeSeed.title_key) : '';
  const { entitlements, quote, generations, busy, error, errorCode, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, refreshGeneration, reload } = useMusicServerState();
  const [mode, setMode] = useState('simple');
  const [description, setDescription] = useState(() => resolveInitialDescription({ sampleSeed, licensedTemplate, challengePrompt }));
  const [activeTemplate, setActiveTemplate] = useState(sampleSeed ? null : licensedTemplate);
  const [activeSeed, setActiveSeed] = useState(sampleSeed);
  const [activeMix, setActiveMix] = useState(sampleMix);
  const [title, setTitle] = useState(() => challengeTitle.slice(0, 80));
  const [modelId, setModelId] = useState('ace-step-1.5');
  const [variety, setVariety] = useState(50);
  const [styleInfluence, setStyleInfluence] = useState(0);
  const [excludeStyles, setExcludeStyles] = useState('');
  const [tempoKey, setTempoKey] = useState({ bpm: '', keyScale: '', timeSignature: '' });
  const [instrumental, setInstrumental] = useState(true);
  const [describeRestored, setDescribeRestored] = useState(false);
  const [direction, setDirection] = useState(EMPTY_MUSIC_DIRECTION);
  const signedOut = SIGN_IN_CODES.has(errorCode);
  const model = useMemo(() => entitlements?.models?.find((item) => item.id === modelId) || entitlements?.models?.[0], [entitlements, modelId]);
  const [sunoInstrumental, setSunoInstrumental] = useState(() => initialSunoInstrumental(model));
  // The model is unknown on the first render and can change: each newly chosen model starts from its own voice default.
  // A refresh that keeps the same model keeps the person's choice, unless that model can no longer sing.
  const instrumentalOnly = Boolean(model?.instrumental_only);
  const voiceModelId = useRef(undefined);
  useEffect(() => {
    if (voiceModelId.current !== model?.id) { voiceModelId.current = model?.id; setSunoInstrumental(instrumentalOnly); }
    else if (instrumentalOnly) setSunoInstrumental(true);
  }, [model?.id, instrumentalOnly]);
  const baseModelName = entitlements?.models?.find((item) => !item.requires_paid_plan)?.name || 'Veyrnox Music';
  const sunoCustomModel = entitlements?.models?.find((item) => isSunoContract(item) && item.generation_modes?.includes('custom'));
  const sunoActive = Boolean(entitlements?.models?.some(isSunoContract));
  const [durationSeconds, setDurationSeconds] = useMusicDuration(model?.controls?.duration_seconds, clearQuote, { active: mode === 'simple' });
  const custom = useMusicCustomDraft({ active: mode === 'custom', defaultModelId: sunoCustomModel?.id || model?.id || modelId, providerContract: sunoCustomModel?.provider_contract || model?.provider_contract || null, onContractStale: reload });
  const customSelectedModel = entitlements?.models?.find((item) => item.id === custom.draft.model_id);
  const customReady = Boolean(customSelectedModel?.generation_modes?.includes('custom') && customSelectedModel?.available !== false);
  const basePrompt = activeSeed ? buildMusicSamplePrompt(activeSeed, description, activeMix) : description.trim();
  const prompt = sunoActive ? basePrompt : buildMusicDirection(basePrompt, direction, 500);
  const sunoPrompt = capSunoText(prompt, sunoLimit(model, 'prompt'));
  // The box shows what was typed, untrimmed: showing the trimmed prompt drops a trailing space on every keystroke.
  const sunoField = capSunoText(description, sunoLimit(model, 'prompt'));
  const concurrencyLimit = Number(entitlements?.concurrency_limit) || 4;
  const activeGenerationCount = generations.filter((item) => !['succeeded', 'partial', 'failed', 'refunded'].includes(item.state)).length;
  const hasSharedSlot = activeGenerationCount < concurrencyLimit;
  // An invalid BPM blocks the quote instead of being dropped and priced as Auto.
  const tempoKeyBlocked = Boolean(model?.controls?.tempo_key_meter && tempoKeyInvalid(tempoKey));
  const canQuote = Boolean((sunoActive ? sunoPrompt : prompt) && (sunoActive || instrumental) && model?.available !== false && entitlements?.available && !busy && hasSharedSlot && !tempoKeyBlocked);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mode') === 'custom') setMode('custom');
  }, []);

  // After signing in from the notice, the balance and models load without a page reload.
  useEffect(() => {
    if (!signedOut) return undefined;
    return onSessionChange((session) => { if (session) reload(); });
  }, [signedOut, reload]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(MUSIC_PUBLIC_DRAFT_KEY) || 'null');
        // An explicit sample or template handoff wins; the stored draft is still consumed.
        const restored = resolveInitialDescription({ sampleSeed, licensedTemplate, challengePrompt, savedPrompt: saved?.prompt });
        if (!sampleSeed && !licensedTemplate && !challengeSeed && restored) {
          setDescription(restored);
          setDescribeRestored(true);
        }
        sessionStorage.removeItem(MUSIC_PUBLIC_DRAFT_KEY);
      } catch {
        sessionStorage.removeItem(MUSIC_PUBLIC_DRAFT_KEY);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [sampleSeed, licensedTemplate, challengeSeed, challengePrompt]);

  function change(setter) {
    return (event) => {
      setter(event.target.type === 'checkbox' ? event.target.checked : event.target.value);
      clearQuote();
    };
  }

  function updateDirection(next) {
    const voiceChanged = next.voice !== direction.voice;
    setDirection(next);
    if (voiceChanged) {
      if (next.voice === 'Instrumental') setInstrumental(true);
      else setInstrumental(Boolean(model?.instrumental_only));
    }
    clearQuote();
  }

  async function review(event) {
    event.preventDefault();
    if (sunoActive || mode !== 'simple' || tempoKeyBlocked) return;
    await reviewQuote({
      mode: 'simple', prompt, title: title.trim(), instrumental: true, model_id: model.id,
      provider_contract: model.provider_contract,
      duration_seconds: durationSeconds,
      ...(model.controls?.variety ? { variety } : {}),
      ...(model.controls?.style_influence ? { style_influence: styleInfluence } : {}),
      ...(model.controls?.exclude_styles ? { exclude_styles: excludeStyles } : {}),
      ...(model.controls?.tempo_key_meter ? tempoKeyQuoteFields(tempoKey) : {}),
    });
  }

  function selectMode(nextMode) {
    setMode(nextMode);
    clearQuote();
  }

  return (
    <div data-testid="song-workbench" className="mx-auto max-w-[1480px] px-3 py-3 sm:px-5 sm:py-5">
      <div className="mb-2 flex flex-col gap-3 sm:mb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.18em] text-vx-accent">Song</p>
          <h1 className="mt-1 font-vx text-2xl font-black tracking-tight sm:text-3xl">Make a Song</h1>
          <p className="mt-2 hidden max-w-2xl text-sm text-vx-fg-body sm:block">{mode === 'simple' ? 'Describe the sound, shape it with clean controls, then review the exact price.' : customReady ? 'Bring your own lyrics and direction, then review the exact price.' : 'Choose a compatible model to continue.'}</p>
        </div>
        {entitlements ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-vx-border bg-vx-panel px-3 py-2">
            <div><span className="block text-sm text-vx-fg-muted">Spendable balance</span><span className="block text-xs text-vx-fg-faint">Active tracks {activeGenerationCount}/{concurrencyLimit}</span></div>
            <div className="text-right"><strong data-testid="music-credits" className="font-vx-mono text-lg text-vx-money">{entitlements.balance} cr</strong></div>
          </div>
        ) : null}
      </div>

      {signedOut ? <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-border bg-vx-panel px-4 py-3 text-sm text-vx-fg-body"><span>{tOr(t, `app.music.suno.err.${errorCode}`, error)}</span><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode: 'sign_in' } }))} className="vx-press min-h-11 rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink hover:bg-vx-accent-hover">{t('oauth.signIn')}</button></div> : null}
      {error && !signedOut ? <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-danger/50 bg-vx-danger/10 px-4 py-3 text-sm text-vx-danger"><span>{tOr(t, `app.music.suno.err.${errorCode}`, error)}</span><button type="button" onClick={reload} className="min-h-9 rounded-full border border-current px-3 font-bold">Retry</button></div> : null}

      <div className="grid gap-4 xl:grid-cols-12">
        <form onSubmit={review} className="self-start rounded-2xl border border-vx-border bg-vx-panel/95 p-4 shadow-[0_24px_80px_rgba(0,0,0,0.18)] xl:sticky xl:top-20 xl:col-span-5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="sr-only font-vx text-2xl font-black sm:not-sr-only">{mode === 'simple' ? 'Direction' : 'Custom draft'}</h2>
            <MusicCreationModeTabs mode={mode} onChange={selectMode} compact />
          </div>

          <div className="mt-4 space-y-4">
            {mode === 'simple' ? (
              sunoActive ? <SunoSimpleFields describeRestored={describeRestored} setDescribeRestored={setDescribeRestored} entitlements={entitlements} model={model} modelId={modelId} setModelId={setModelId} description={sunoField} setDescription={setDescription} sampleSeed={activeSeed} sampleMix={activeMix} onRemoveSample={() => { setActiveSeed(null); setActiveMix(null); clearQuote(); }} instrumental={sunoInstrumental} setInstrumental={setSunoInstrumental} quote={quote} busy={busy} clearQuote={clearQuote} reviewQuote={reviewQuote} confirmQuote={confirmQuote} canQuote={canQuote} hasSharedSlot={hasSharedSlot} /> : <>
            <MusicSampleSeedCard seed={activeSeed} mix={activeMix} onRemove={() => { setActiveSeed(null); setActiveMix(null); clearQuote(); }} />
            <LicensedTemplateCard template={activeTemplate} disabled={Boolean(busy)} onRemove={() => {
              // The description began as the template direction, so it goes with the template; any reviewed quote goes too.
              setDescription('');
              setActiveTemplate(null);
              clearQuote();
            }} />
            <label className="block">
              <span className="flex items-center justify-between text-sm font-bold text-vx-fg-body"><span>{activeSeed ? 'Add a new direction' : 'Describe the sound'}</span><span className="font-vx-mono text-xs text-vx-fg-faint">{description.length}/{activeSeed ? MUSIC_SAMPLE_DIRECTION_MAX : 500}</span></span>
              <textarea value={description} onChange={change(setDescription)} maxLength={activeSeed ? MUSIC_SAMPLE_DIRECTION_MAX : 500} rows={4} placeholder={activeSeed ? 'Optional: make it slower, add dusty piano, and open into a wide final chorus' : 'A slow instrumental night drive with brushed drums and glassy synths'} className="mt-2 w-full resize-y rounded-2xl border border-vx-border-boost bg-vx-base px-4 py-3 leading-6 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
            </label>
            <button type="button" onClick={() => { setDescription((current) => nextMusicPrompt(current)); clearQuote(); }} className="min-h-10 rounded-xl border border-vx-border px-3 text-sm font-bold text-vx-fg-body hover:border-vx-accent">Try a direction</button>
            <label className="block text-sm font-bold text-vx-fg-body">
              Working title <span className="font-normal text-vx-fg-muted">(optional)</span>
              <input value={title} onChange={change(setTitle)} maxLength={80} placeholder="Harbour Frame" className="mt-2 min-h-12 w-full rounded-xl border border-vx-border-boost bg-vx-base px-4 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
            </label>
            <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} voiceLocked={model?.instrumental_only} />
            <fieldset>
              <legend className="text-sm font-bold text-vx-fg-body">Verified model</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {(entitlements?.models || []).map((item) => <button key={item.id} type="button" aria-pressed={(model?.id || modelId) === item.id} disabled={item.available === false} onClick={() => { setModelId(item.id); clearQuote(); }} className={`min-h-10 rounded-xl border px-3 text-sm font-bold disabled:opacity-40 ${(model?.id || modelId) === item.id ? 'border-vx-accent bg-vx-accent/12 text-vx-accent' : 'border-vx-border bg-vx-base text-vx-fg-body hover:border-vx-border-boost'}`}>{item.name}</button>)}
                {!entitlements?.models?.length ? <span className="text-sm text-vx-fg-muted">Loading verified models…</span> : null}
              </div>
            </fieldset>
            {model?.available === false ? <p role="status" className="rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm text-vx-fg-muted">This higher-quality model requires an active paid plan. Choose {baseModelName} or open Credits &amp; billing to upgrade.</p> : null}
            {model?.controls?.duration_seconds ? (
              <MusicDurationField id="music-duration" ariaLabel="Song duration" value={durationSeconds} onChange={change((value) => setDurationSeconds(Number(value)))} bounds={model.controls.duration_seconds} blockSeconds={model.controls.duration_price_block_seconds} />
            ) : null}
            {model?.controls?.variety ? (
              <details className="rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm text-vx-fg-body">
                <summary className="cursor-pointer font-bold">Advanced controls</summary>
                <div className="mt-4 space-y-5 border-t border-vx-border pt-4">
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Variety</span><output htmlFor="music-variety" className="font-vx-mono text-xs text-vx-accent">{variety}%</output></span>
                    <input id="music-variety" aria-label="Variety" type="range" min="0" max="100" step="1" value={variety} onChange={change((value) => setVariety(Number(value)))} className="mt-3 w-full accent-vx-accent" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Higher values ask {model.name} for more creative, diverse musical decisions. 50 keeps its verified provider default.</span>
                  </label>
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Style influence</span><output htmlFor="music-style-influence" className="font-vx-mono text-xs text-vx-accent">{styleInfluence}%</output></span>
                    <input id="music-style-influence" aria-label="Style influence" type="range" min="0" max="100" step="1" value={styleInfluence} onChange={change((value) => setStyleInfluence(Number(value)))} className="mt-3 w-full accent-vx-accent" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Higher values strengthen language-model guidance. Any value above 0 can make provider generation substantially slower; 0 keeps its verified default.</span>
                  </label>
                  <label className="block font-bold">
                    <span className="flex items-center justify-between gap-3"><span>Exclude styles or instruments</span><span className="font-vx-mono text-xs text-vx-fg-faint">{excludeStyles.length}/500</span></span>
                    <input value={excludeStyles} onChange={change(setExcludeStyles)} maxLength={500} placeholder="e.g. distorted guitar, orchestral strings" className="mt-2 min-h-12 w-full rounded-xl border border-vx-border-boost bg-vx-panel px-4 font-normal text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
                    <span className="mt-2 block font-normal leading-5 text-vx-fg-muted">Sent as {model.name}&apos;s negative music guidance; it is not a guaranteed content filter.</span>
                  </label>
                  {model.controls?.tempo_key_meter ? <MusicTempoKeyControls value={tempoKey} onChange={(next) => { setTempoKey(next); clearQuote(); }} /> : null}
                </div>
              </details>
            ) : null}
            <label className="flex min-h-12 items-center justify-between gap-4 rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm font-bold text-vx-fg-body">
              <span><span className="block">Instrumental</span><span className="font-normal text-vx-fg-muted">Required for this verified model</span></span>
              <input type="checkbox" checked={instrumental} onChange={change(setInstrumental)} className="h-5 w-5 accent-vx-accent" />
            </label>

            {!entitlements?.available && entitlements ? <p role="status" className="rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm text-vx-fg-muted">Server generation is paused. You can review this screen, but no quote or spend can start.</p> : null}
            {!hasSharedSlot ? <p role="status" className="rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm text-vx-fg-muted">All four shared request slots are active. New quotes stay paused until one track finishes.</p> : null}
            {!instrumental ? <p role="status" className="text-sm text-vx-fg-muted">Vocal and lyrics generation is not connected in this increment.</p> : null}
            <section aria-label="Credit quote" data-testid="music-quote" className="rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-4">
              {quote ? (
                <>
                  <div className="flex items-center justify-between gap-3 text-sm text-vx-fg-body"><span>1 track</span><strong className="font-vx-mono text-vx-money">{quote.total_credits} credits</strong></div>
                  <p className="mt-2 text-xs leading-5 text-vx-fg-muted">Exact live-catalog quote. Balance after confirmation: {quote.balance_after}. Expires {new Date(quote.expires_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</p>
                </>
              ) : <p className="text-sm text-vx-fg-muted">Review the direction to receive an exact, short-lived quote before spending.</p>}
            </section>

            {!quote ? (
              <button type="submit" disabled={!canQuote} className="vx-press min-h-11 w-full rounded-xl bg-vx-accent px-4 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover disabled:cursor-not-allowed disabled:opacity-40">
                {busy === 'quoting' ? 'Reviewing live price…' : 'Review exact quote'}
              </button>
            ) : (
              <button type="button" onClick={() => confirmQuote({ title: title.trim() })} disabled={!quote.affordable || Boolean(busy) || !hasSharedSlot} className="vx-press min-h-11 w-full rounded-xl bg-vx-accent px-4 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover disabled:cursor-not-allowed disabled:opacity-40">
                {busy === 'confirming' ? 'Confirming one track…' : quote.affordable ? `Create one track · ${quote.total_credits} cr` : 'Not enough spendable credits'}
              </button>
            )}
            <p className="text-center text-xs text-vx-fg-faint">Credits move only after confirmation. Your track is tracked independently.</p>
              </>
            ) : sunoActive ? <SunoCustomDraftFields custom={custom} entitlements={entitlements} quote={quote} busy={busy} clearQuote={clearQuote} quoteRevisionNow={quoteRevisionNow} reviewQuote={reviewQuote} confirmQuote={confirmQuote} hasSharedSlot={hasSharedSlot} /> : <CustomDraftFields custom={custom} entitlements={entitlements} quote={quote} busy={busy} clearQuote={clearQuote} quoteRevisionNow={quoteRevisionNow} reviewQuote={reviewQuote} confirmQuote={confirmQuote} hasSharedSlot={hasSharedSlot} />}
          </div>
        </form>

        <section aria-labelledby="results-title" className="min-w-0 rounded-2xl border border-vx-border bg-vx-panel/55 p-4 xl:col-span-7 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-vx-border pb-4"><div><p className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.18em] text-vx-accent">{mode === 'simple' ? 'Your track' : 'Revision-safe writing'}</p><h2 id="results-title" className="mt-1 font-vx text-xl font-black">{mode === 'simple' ? 'Current creation' : 'Lyrics workspace'}</h2></div><span className="rounded-lg border border-vx-border bg-vx-base px-2 py-1 font-vx-mono text-[10px] uppercase text-vx-fg-muted">Private</span></div>
          {mode === 'custom' && !generations.length ? (
            <div className="rounded-2xl border border-dashed border-vx-border p-8 sm:p-12">
              <p className="font-vx text-2xl font-black">{customReady ? 'Your draft can become a private track.' : 'Draft first. Generate only when verified.'}</p>
              <p className="mt-3 max-w-xl text-vx-fg-muted">{customReady ? 'The selected paid model uses your saved style and, unless the track is instrumental, your lyrics. Lyrics need your ownership declaration. Nothing is spent until you review the price and confirm.' : 'This workspace keeps original lyrics, style direction and title with optimistic revisions. Choose a Custom-ready catalog model before any quote or spend.'}</p>
              <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-2xl bg-vx-panel p-4"><dt className="text-vx-fg-muted">Current revision</dt><dd className="mt-1 font-vx-mono font-bold">{custom.draft.revision}</dd></div>
                <div className="rounded-2xl bg-vx-panel p-4"><dt className="text-vx-fg-muted">Generation</dt><dd className="mt-1 font-bold">{customReady ? 'Ready for price review' : 'Catalog incompatible'}</dd></div>
              </dl>
            </div>
          ) : !generations.length ? (
            <div className="rounded-2xl border border-dashed border-vx-border p-8 sm:p-12"><p className="font-vx text-2xl font-black">Your track will land here.</p><p className="mt-3 max-w-xl text-vx-fg-muted">Reviewing a quote does not create or charge anything. After confirmation, the track progresses privately.</p></div>
          ) : (
            <div className="space-y-5">{generations.map((generation, index) => (
              <section key={generation.id} data-testid={`music-generation-${generation.id}`} aria-label={`Music request ${generations.length - index}`} className="rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-accent">Track request</p><h3 className="mt-1 font-vx text-xl font-black">{generation.title || 'Untitled sound draft'}</h3></div><span className="rounded-full border border-vx-border px-3 py-1 font-vx-mono text-xs uppercase text-vx-fg-muted">{generation.state}</span></div>
                <div className="space-y-3">{(generation.candidates || []).map((candidate) => <MusicServerCandidate key={candidate.job_id || candidate.ordinal} candidate={candidate} title={generation.title} onCancelled={() => refreshGeneration(generation.id)} />)}</div>
              </section>
            ))}</div>
          )}
          <MusicRecentSongs shownJobIds={generations.flatMap((item) => (item.candidates || []).map((candidate) => candidate.job_id))} />
        </section>
      </div>
    </div>
  );
}
