'use client';

import { useEffect, useRef, useState } from 'react';

import { MusicDescribeRestoredNotice } from './MusicDescribeRestoredNotice';
import { MusicSunoControls } from './MusicSunoControls';
import { useI18n } from '../../../../components/I18nProvider';

import { capSunoText, isSunoContract, SUNO_CONTROL_DEFAULTS, sunoCustomQuoteRequest, sunoCustomBlockReason, sunoCustomMissing, sunoCustomReady, sunoEditLimit, sunoLimit, sunoLanguageOverhead, sunoVoiceControls } from './musicSunoForm';
import { MusicSongLanguageField } from './MusicSongLanguageField';

import { canMergeMusicStyleDirection, mergeMusicStyleDirection, MusicAdvancedDirectionFields } from './MusicAdvancedDirectionFields';
import { replaceMusicStyleText, splitMusicStyleDirection } from './musicStyleDirection';

import { MusicCreateControlsRow } from './MusicCreateControlsRow';
import { MusicCreateAction } from './MusicCreateAction';
import { MusicLyricsToolbar } from './MusicLyricsToolbar';
import { useMusicLyricsAssistant } from './useMusicLyricsAssistant';
import { useMusicCreateSession } from './MusicCreateSession';
import { sunoDuration } from './musicSunoForm';
import { LiveSlider } from '../LiveSlider';

export function SunoCustomDraftFields({ custom, entitlements, busy, clearQuote, quoteRevisionNow, reviewQuote, hasSharedSlot }) {
  const { t } = useI18n();
  const { pendingConfirmation, kinds } = useMusicCreateSession();
  const editor = useRef(null);
  const limits = { lyrics_max: sunoLimit(entitlements?.models?.find(isSunoContract), 'lyrics') };
  const assistant = useMusicLyricsAssistant(custom, limits);
  const model = entitlements?.models?.find((item) => item.provider_contract === 'crun-suno-v1' && item.generation_modes?.includes('custom'));
  const [controls, setControls] = useState(SUNO_CONTROL_DEFAULTS);
  const [directionError, setDirectionError] = useState('');
  // The saved style carries the Smart Direction suffix; the chips show it and the style box shows only the user's words.
  const style = splitMusicStyleDirection(custom.draft.styles);
  const direction = style.direction;
  const songLanguage = controls.instrumental ? 'auto' : (custom.draft.song_language || 'auto');
  const languageOverhead = controls.instrumental ? 0 : sunoLanguageOverhead(entitlements?.song_languages, songLanguage, { style: true });
  const stylesMax = sunoLimit(model, 'styles');
  const effectiveStylesMax = Number.isSafeInteger(stylesMax) ? Math.max(0, stylesMax - languageOverhead) : stylesMax;
  const styleTooLongForLanguage = Boolean(
    !controls.instrumental && languageOverhead > 0 && Number.isSafeInteger(stylesMax)
    && Array.from(String(custom.draft.styles || '').trim()).length + languageOverhead > stylesMax,
  );
  const [voiceSynced, setVoiceSynced] = useState(false);
  if (custom.loaded && !voiceSynced) {
    setVoiceSynced(true);
    if (direction.voice) setControls((current) => ({ ...current, ...sunoVoiceControls(direction.voice) }));
  }

  useEffect(() => {
    if (custom.loaded && model?.id && custom.draft.model_id !== model.id) custom.update('model_id', model.id);
  }, [custom, model]);

  useEffect(() => {
    if (model?.instrumental_only && !controls.instrumental) setControls(current => ({ ...current, instrumental: true }));
  }, [model?.instrumental_only, controls.instrumental]);

  useEffect(() => {
    if (controls.instrumental && custom.loaded && custom.draft.song_language && custom.draft.song_language !== 'auto') {
      custom.update('song_language', 'auto');
    }
  }, [controls.instrumental, custom]);

  useEffect(() => { clearQuote(); }, [clearQuote, custom.draft.lyrics, custom.draft.styles, custom.draft.title, custom.draft.song_language, controls]);

  function updateControl(field, value) {
    clearQuote();
    setControls((current) => ({ ...current, [field]: value }));
  }

  function updateDirection(next) {
    if (!canMergeMusicStyleDirection(custom.draft.styles, next, effectiveStylesMax)) {
      setDirectionError(t('app.music.suno.lyricsMode.styleFull'));
      return;
    }
    const voiceChanged = next.voice !== direction.voice;
    setDirectionError('');
    custom.update('styles', mergeMusicStyleDirection(custom.draft.styles, next, effectiveStylesMax));
    if (voiceChanged) setControls((current) => ({ ...current, ...sunoVoiceControls(next.voice) }));
    clearQuote();
  }

  function updateDraft(field, value) {
    clearQuote();
    if (field !== 'styles') return custom.update(field, value);
    const editStylesMax = sunoEditLimit(stylesMax, effectiveStylesMax, custom.draft.styles);
    return custom.update('styles', (current) => replaceMusicStyleText(current, value, editStylesMax ?? Infinity));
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
      ? sunoCustomQuoteRequest({ model: activeModel, draft: serverDraft, controls, songLanguage })
      : null;
  }

  async function review() {
    if (sunoCustomBlockReason(model) || styleTooLongForLanguage || !sunoCustomReady({ model, draft: custom.draft, controls }) || busy || custom.status === 'saving') return;
    if (custom.draft.provider_contract !== model.provider_contract) {
      await custom.refresh();
      return;
    }
    const startedAt = quoteRevisionNow();
    const saved = custom.dirty || custom.status !== 'saved' || !custom.draft.id ? await custom.saveNow() : custom.draft;
    if (!saved) return;
    return reviewQuote(sunoCustomQuoteRequest({ model, draft: saved, controls, songLanguage }), startedAt, refreshQuoteRequest);
  }

  if (custom.loadFailed) return <>{kinds}<div role="alert"><p>{t('app.music.suno.err.unknown')}</p><button type="button" onClick={custom.retry} className="min-h-11">{t('app.music.suno.retry')}</button></div></>;
  if (!custom.loaded) return <div className="space-y-3"><div aria-busy="true" className="vx-shimmer h-48 rounded-2xl bg-vx-base" />{kinds}</div>;
  const blockReason = sunoCustomBlockReason(model);
  const ready = !blockReason && !styleTooLongForLanguage && sunoCustomReady({ model, draft: custom.draft, controls }) && hasSharedSlot && !custom.conflict && custom.status !== 'saving';
  const missing = blockReason || (styleTooLongForLanguage ? 'song_language_too_long' : sunoCustomMissing({ model, draft: custom.draft, controls }));
  const request = model ? sunoCustomQuoteRequest({ model, draft: custom.draft, controls, songLanguage }) : null;
  return <>
    <fieldset data-testid="music-draft-fields" data-draft-status={custom.status} data-draft-revision={custom.draft.revision} disabled={Boolean(pendingConfirmation)} className="min-w-0 space-y-3">
      {custom.restored ? <MusicDescribeRestoredNotice onStartFresh={startFresh} disabled={Boolean(custom.conflict)} /> : null}
      {custom.notice ? <p role="status" className="rounded-xl border border-vx-border bg-vx-panel p-3 text-sm">{t(`app.music.suno.${custom.notice}`)}</p> : null}
      {custom.previousText ? <button type="button" onClick={custom.copyPreviousText} className="min-h-11 rounded-full border border-vx-border px-3">{t('app.music.suno.copyPreviousText')}</button> : null}
      {directionError ? <p role="alert" className="text-sm text-vx-danger">{directionError}</p> : null}
      <MusicLyricsToolbar value={custom.draft.lyrics} onChange={value => updateDraft('lyrics', value)} maxLength={sunoLimit(model, 'lyrics')} editor={editor} assistant={assistant} disabled={custom.status === 'saving' || custom.status === 'error' || Boolean(custom.conflict)} />
      <label htmlFor="suno-lyrics" className="sr-only">{t('app.music.suno.lyrics')}</label>
      <textarea ref={editor} id="suno-lyrics" value={custom.draft.lyrics} onChange={event => updateDraft('lyrics', capSunoText(event.target.value, sunoLimit(model, 'lyrics')))} aria-describedby="suno-lyrics-count" rows={4} className="block h-[clamp(8rem,calc(100dvh-43rem),20rem)] sm:h-[clamp(8rem,calc(100dvh-38rem),24rem)] min-h-[8rem] w-full flex-1 resize-none overflow-y-auto rounded-2xl border border-vx-border bg-vx-base px-4 py-3 font-vx-mono text-sm leading-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-vx-accent" />
      <span id="suno-lyrics-count" aria-live="polite" className="sr-only">{Array.from(custom.draft.lyrics).length}/{sunoLimit(model, 'lyrics')}</span>
      <MusicCreateControlsRow instrumental={controls.instrumental} locked={model?.instrumental_only} onInstrumental={checked => updateDirection({ ...direction, voice: checked ? 'Instrumental' : '' })}
        durationText={`${sunoDuration(model, controls.durationSeconds)}s`} duration={model?.controls?.duration_seconds && <LiveSlider id="suno-duration" label={t('app.music.suno.duration')} min={model.controls.duration_seconds.min} max={model.controls.duration_seconds.max} value={sunoDuration(model, controls.durationSeconds)} formatValue={value => `${value} ${t('app.music.suno.seconds')}`} resetValue={sunoDuration(model, null)} onChange={value => updateControl('durationSeconds', value)} />}
        modelText={model?.controls?.suno_model_labels?.[controls.sunoModel] || controls.sunoModel} models={model?.controls?.suno_model?.length > 1 && <div role="group" aria-label={t('app.music.suno.model')} className="space-y-2">{model.controls.suno_model.map(value => <button key={value} type="button" aria-pressed={controls.sunoModel === value} onClick={() => updateControl('sunoModel', value)} className="block min-h-11 w-full rounded-xl border border-vx-border px-3 text-start aria-pressed:border-vx-accent">{model.controls.suno_model_labels?.[value] || value}</button>)}</div>}
        style={<MusicSunoControls model={model} draft={{ ...custom.draft, styles: style.text }} updateDraft={updateDraft} controls={controls} updateControl={updateControl} styleOverhead={languageOverhead} showLyrics={false} showModel={false} showDuration={false} showRights={false} directionFields={<MusicAdvancedDirectionFields value={direction} onChange={updateDirection} voiceLocked={model?.instrumental_only} />} />} />
      {!controls.instrumental ? <MusicSongLanguageField id="suno-custom-song-language" languages={entitlements?.song_languages} value={songLanguage} onChange={(value) => updateDraft('song_language', value)} /> : null}
      {styleTooLongForLanguage ? <p role="alert" className="text-xs text-vx-danger">{t('app.music.suno.songLanguageTooLong')}</p> : null}
      {!controls.instrumental ? <label className="flex min-h-11 items-center gap-2 text-xs text-vx-fg-body"><input type="checkbox" checked={controls.rightsConfirmed} onChange={event => updateControl('rightsConfirmed', event.target.checked)} className="h-5 w-5 shrink-0 accent-vx-accent" /><span>{t('app.music.suno.rights')}</span></label> : null}
      {assistant.proposal}
      {custom.conflict ? <div className="flex flex-wrap gap-2"><button type="button" onClick={custom.loadNewer} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold">{t('app.music.suno.useServer')}</button><button type="button" onClick={custom.keepMine} className="min-h-11 rounded-full border border-vx-accent px-4 text-sm font-bold">{t('app.music.suno.keepMine')}</button></div> : null}
    </fieldset>
    <MusicCreateAction statusId="suno-custom-missing" request={request} ready={ready} review={review} custom={custom} context={{ title: custom.draft.title.trim(), onContractStale: refreshQuoteRequest }} hasSharedSlot={hasSharedSlot} missing={missing === 'song_language_too_long' ? t('app.music.suno.songLanguageTooLong') : missing ? t(`app.music.suno.hint.${missing}`) : ''} />
  </>;
}
