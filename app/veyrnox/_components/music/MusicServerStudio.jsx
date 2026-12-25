'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient';

import { useMusicServerState } from './useMusicServerState';

import { useMusicDuration } from './useMusicDuration';

import { tempoKeyInvalid, tempoKeyQuoteFields } from './MusicTempoKeyControls';
import { useMusicCustomDraft } from './useMusicCustomDraft';

import { resolveInitialDescription } from '../../../../lib/licensedTrackTemplates.js';

import { buildMusicSamplePrompt } from '../../../../lib/musicDiscover.js';
import { takeSong } from '../../../lib/songHandoff.mjs';

import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { capSunoText, initialSunoInstrumental, isSunoContract, sunoLimit } from './musicSunoForm';

import { MusicCreationModeTabs } from './MusicCreationModeTabs';
import { buildMusicDirection, EMPTY_MUSIC_DIRECTION } from './MusicAdvancedDirectionFields';

import { SunoSimpleFields } from './SunoSimpleFields';
import { SunoCustomDraftFields } from './SunoCustomDraftFields';
import { CustomDraftFields } from './CustomDraftFields';
import { MusicSimpleFields } from './MusicSimpleFields';
import { MusicCreateResults } from './MusicCreateResults';
import { MusicCreateSession } from './MusicCreateSession';
import { MusicSourceUploadPanel } from './MusicSourceUploadPanel';
import { useOneCreateBox } from '../OneCreateBoxFlag';
import { MusicKindTabs } from '../create/KindChoices';
// Being signed out is not a failure: these codes get a neutral notice with Sign in instead of the error banner.
const SIGN_IN_CODES = new Set(['no_token', 'unauthenticated']);

export function MusicServerStudio({ sourcesEnabled = false, initialMode = 'simple', sampleSeed = null, sampleMix = null, licensedTemplate = null, challengeSeed = null }) {
  const { t } = useI18n();
  const oneBox = useOneCreateBox();
  const challengePrompt = challengeSeed ? t(challengeSeed.prompt_key) : '';
  const challengeTitle = challengeSeed ? t(challengeSeed.title_key) : '';
  const { entitlements, quote, generations, busy, error, errorCode, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, refreshGeneration, reload, pendingConfirmation, abandonConfirmation, reconciled } = useMusicServerState({ guardConfirmation: true });
  const [userId, setUserId] = useState(() => getStoredUserId());
  useEffect(() => onSessionChange(() => setUserId(getStoredUserId())), []);
  const [mode, setMode] = useState(initialMode === 'custom' ? 'custom' : 'simple');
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
  const [sourceId, setSourceId] = useState(null);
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
  const sunoCustomModel = entitlements?.models?.find((item) => isSunoContract(item) && item.generation_modes?.includes('custom'));
  const sunoActive = Boolean(entitlements?.models?.some(isSunoContract));
  useEffect(() => {
    if (!sunoActive && model?.instrumental_only && !instrumental) { setInstrumental(true); setDirection(current => ({ ...current, voice: 'Instrumental' })); clearQuote(); }
  }, [sunoActive, model?.instrumental_only, instrumental, clearQuote]);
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
  const canQuote = Boolean((sunoActive ? sunoPrompt : prompt) && (sunoActive || instrumental) && model?.available !== false && entitlements?.available && !busy && hasSharedSlot && !tempoKeyBlocked && !sourceId);

  // After signing in from the notice, the balance and models load without a page reload.
  useEffect(() => {
    if (!signedOut) return undefined;
    return onSessionChange((session) => { if (session) reload(); });
  }, [signedOut, reload]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const { idea, savedPrompt } = takeSong(getStoredUserId());
        if (!sampleSeed && !licensedTemplate && !challengeSeed && idea
            && typeof idea.description === 'string' && typeof idea.title === 'string') {
          setDescription(idea.description);
          setTitle(idea.title.slice(0, 80));
          if (typeof idea.modelId === 'string') setModelId(idea.modelId);
          setDescribeRestored(true);
          return;
        }
        // An explicit sample or template handoff wins; the stored draft is still consumed.
        const restored = resolveInitialDescription({ sampleSeed, licensedTemplate, challengePrompt, savedPrompt });
        if (!sampleSeed && !licensedTemplate && !challengeSeed && restored) {
          setDescription(restored);
          setDescribeRestored(true);
        }
      } catch {
        // The form works without tab storage.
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

  const request = model ? {
      mode: 'simple', prompt, title: title.trim(), instrumental: true, model_id: model.id,
      provider_contract: model.provider_contract, duration_seconds: durationSeconds,
      ...(model.controls?.variety ? { variety } : {}),
      ...(model.controls?.style_influence ? { style_influence: styleInfluence } : {}),
      ...(model.controls?.exclude_styles ? { exclude_styles: excludeStyles } : {}),
      ...(model.controls?.tempo_key_meter ? tempoKeyQuoteFields(tempoKey) : {}),
  } : null;
  async function review() {
    if (sunoActive || mode !== 'simple' || tempoKeyBlocked || !canQuote) return null;
    return reviewQuote(request);
  }
  function removeSample() { setActiveSeed(null); setActiveMix(null); clearQuote(); }
  function removeTemplate() { setDescription(''); setActiveTemplate(null); clearQuote(); }
  function startFresh() { setDescription(''); setTitle(''); setDirection(EMPTY_MUSIC_DIRECTION); setInstrumental(true); setSourceId(null); setDescribeRestored(false); clearQuote(); }
  function selectMode(nextMode) {
    if (pendingConfirmation) return;
    setMode(nextMode);
    if (nextMode !== 'simple') setSourceId(null);
    clearQuote();
  }

  // Only a short-lived, account-bound description travels across checkout. Never restore a price or a send.
  function keepIdea() { return mode === 'simple' ? storeIdea() : undefined; }
  function storeIdea() {
    if (!userId || getStoredUserId() !== userId) return;
    try {
      const idea = JSON.stringify({ userId, description, title, modelId: model?.id, at: Date.now() });
      sessionStorage.setItem('vx:offer-song', idea);
      return sessionStorage.getItem('vx:offer-song') === idea;
    } catch { /* Dismissal still preserves the live form. */ }
  }
  // Another choice in the one box takes the place of this page. The description and title wait in this tab for the way back;
  // lyrics that could not be saved hold the page, on the side that says why.
  async function leaveForAnother() {
    if (description.trim() || title.trim()) storeIdea();
    const ready = await custom.readyToLeave();
    if (!ready && mode === 'simple') selectMode('custom');
    return ready;
  }
  // Lyrics stay in their saved draft: only a description is words for something else.
  const kinds = oneBox ? <MusicKindTabs making="song" words={mode === 'simple' ? description : ''} beforeLeave={leaveForAnother} /> : null;
  const session = { model: mode === 'simple' ? model : customSelectedModel, keepIdea, quote, busy, pendingConfirmation, abandonConfirmation, reconciled, reviewQuote, confirmQuote, quoteRevisionNow, entitlements,
    // An unfinished order disables the fields: the choices are then drawn above them, because they lead away from here.
    kinds: pendingConfirmation ? null : kinds,
    signedIn: Boolean(userId) && !signedOut, accountMatches: Boolean(userId) && userId === pendingConfirmation?.userId };
  return <MusicCreateSession.Provider value={session}>
    <div data-testid="song-workbench" data-balance={entitlements?.balance ?? undefined} className={`mx-auto px-3 py-3 sm:px-5 sm:py-4 ${oneBox ? 'max-w-3xl' : 'max-w-[1480px]'}`}>
      <header className="mb-3 flex flex-wrap items-center gap-3">
        <h1 className="font-vx text-2xl font-bold">{t('app.music.suno.create.heading')}</h1>
        <div className="order-3 w-full sm:order-none sm:w-auto"><MusicCreationModeTabs mode={mode} onChange={selectMode} disabled={Boolean(pendingConfirmation)} /></div>
      </header>
      {signedOut ? <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-border bg-vx-panel px-4 py-3 text-sm text-vx-fg-body"><span>{tOr(t, `app.music.suno.err.${errorCode}`, error)}</span><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required', { detail: { mode: 'sign_in' } }))} className="vx-press min-h-11 rounded-full bg-vx-accent px-4 font-bold text-vx-accent-ink hover:bg-vx-accent-hover">{t('oauth.signIn')}</button></div> : null}
      {error && !pendingConfirmation && !signedOut && errorCode !== 'quote_already_used' ? <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-danger/50 bg-vx-danger/10 px-4 py-3 text-sm text-vx-danger"><span>{tOr(t, `app.music.suno.err.${errorCode}`, error)}</span><button type="button" onClick={reload} className="min-h-11 rounded-full border border-current px-3 font-bold">{t('app.music.suno.retry')}</button></div> : null}

      <div className={oneBox ? 'space-y-8' : 'grid gap-3 xl:grid-cols-12'}>
        <div data-testid={oneBox ? 'create-one-box' : undefined} className={oneBox ? 'vx-prompt-ring min-w-0' : 'contents'}><form onSubmit={event => event.preventDefault()} className="min-w-0 self-start rounded-2xl border border-vx-border bg-vx-panel p-3 xl:col-span-5 sm:p-4">
          <div className="space-y-3">
            {pendingConfirmation ? kinds : null}
            {mode === 'simple' ? (sunoActive
              ? <SunoSimpleFields {...{ describeRestored, setDescribeRestored, entitlements, model, modelId, setModelId, setDescription, instrumental: sunoInstrumental, setInstrumental: setSunoInstrumental, clearQuote, reviewQuote, canQuote, hasSharedSlot, title, setTitle, activeTemplate }} description={sunoField} sampleSeed={activeSeed} sampleMix={activeMix} onRemoveSample={removeSample} onRemoveTemplate={removeTemplate} />
              : <MusicSimpleFields {...{ activeSeed, activeMix, activeTemplate, removeSample, removeTemplate, description, setDescription, title, setTitle, direction, updateDirection, entitlements, model, modelId, setModelId, durationSeconds, setDurationSeconds, variety, setVariety, styleInfluence, setStyleInfluence, excludeStyles, setExcludeStyles, tempoKey, setTempoKey, instrumental, setInstrumental, change, clearQuote, request, review, canQuote, hasSharedSlot, describeRestored, startFresh }} />)
              : sunoActive ? <SunoCustomDraftFields {...{ custom, entitlements, quote, busy, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, hasSharedSlot }} />
              : <CustomDraftFields {...{ custom, entitlements, quote, busy, clearQuote, quoteRevisionNow, reviewQuote, confirmQuote, hasSharedSlot }} />}
            {mode === 'simple' ? <MusicSourceUploadPanel enabled={sourcesEnabled} selectedId={sourceId} onSelectionChange={(next) => { setSourceId(next); clearQuote(); }} /> : null}
            {sourceId ? <p role="status" className="rounded-2xl border border-vx-border bg-vx-base px-4 py-3 text-sm text-vx-fg-muted">{t('app.music.suno.create.attachedNotice')}</p> : null}
          </div>
        </form></div>
        <MusicCreateResults {...{ mode, custom, customReady, generations, refreshGeneration, reconciled }} />
      </div>
    </div>
  </MusicCreateSession.Provider>;
}
