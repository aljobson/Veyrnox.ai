'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { MusicDurationField } from './MusicDurationField';

import { useMusicDuration } from './useMusicDuration';

import { MusicDescribeRestoredNotice } from './MusicDescribeRestoredNotice';

import { useI18n } from '../../../../components/I18nProvider';

import { augmentMusicStyle } from './musicWriting';

import { canMergeMusicStyleDirection, mergeMusicStyleDirection, MusicAdvancedDirectionFields } from './MusicAdvancedDirectionFields';
import { replaceMusicStyleText, splitMusicStyleDirection } from './musicStyleDirection';

import { MusicCreateControlsRow, MusicModelChoices } from './MusicCreateControlsRow';
import { MusicCreateAction } from './MusicCreateAction';
import { MusicLyricsToolbar } from './MusicLyricsToolbar';
import { useMusicLyricsAssistant } from './useMusicLyricsAssistant';
import { useMusicCreateSession } from './MusicCreateSession';
import { sunoError } from './musicCreateCopy';

export function CustomDraftFields({ custom, entitlements, busy, clearQuote, quoteRevisionNow, reviewQuote, hasSharedSlot }) {
  const { t } = useI18n();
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
  const { pendingConfirmation } = useMusicCreateSession();
  const editor = useRef(null);
  const assistant = useMusicLyricsAssistant(custom, limits);
  const selectedModel = entitlements?.models?.find((item) => item.id === custom.draft.model_id) || entitlements?.models?.[0];
  const availableCustomModel = entitlements?.models?.find((item) => item.generation_modes?.includes('custom') && item.available !== false);
  const controls = selectedModel?.controls || {};
  const [durationSeconds, setDurationSeconds] = useMusicDuration(controls.duration_seconds, clearQuote);
  const customSupported = selectedModel?.generation_modes?.includes('custom') && selectedModel?.available !== false;
  const canQuoteCustom = Boolean(customSupported && custom.draft.styles.trim()
    && (instrumental || (custom.draft.lyrics.trim() && rightsConfirmed))
    && hasSharedSlot && !busy && !custom.conflict && custom.status !== 'saving');

  useEffect(() => {
    if (selectedModel?.instrumental_only && !instrumental) setInstrumental(true);
  }, [selectedModel?.instrumental_only, instrumental]);

  useEffect(() => {
    clearQuote();
  }, [clearQuote, custom.draft.lyrics, custom.draft.styles, custom.draft.title, custom.draft.model_id]);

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

  async function reviewCustomQuote() {
    if (!canQuoteCustom) return;
    setGenerationError('');
    const startedAt = quoteRevisionNow();
    const saved = await custom.saveNow();
    if (!saved) {
      setGenerationError('Save the current private draft before reviewing its generation quote.');
      return;
    }
    return reviewQuote({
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

  const request = {
    mode: 'custom', draft_revision: custom.draft.revision, draft_id: custom.draft.id,
    provider_contract: selectedModel?.provider_contract, instrumental,
    rights_confirmed: instrumental ? false : rightsConfirmed, duration_seconds: durationSeconds,
  };
  return <>
    <fieldset data-testid="music-draft-fields" data-draft-status={custom.status} data-draft-revision={custom.draft.revision} disabled={Boolean(pendingConfirmation)} className="min-w-0 space-y-3">
      {custom.restored ? <MusicDescribeRestoredNotice onStartFresh={() => { custom.clearDraft(); setInstrumental(false); setRightsConfirmed(false); clearQuote(); }} disabled={Boolean(custom.conflict)} /> : null}
      <MusicLyricsToolbar value={custom.draft.lyrics} onChange={value => { custom.update('lyrics', value); clearQuote(); }} maxLength={limits.lyrics_max} editor={editor} assistant={assistant} disabled={custom.status === 'saving' || custom.status === 'error' || Boolean(custom.conflict)} onExpandStyle={() => { custom.update('styles', (current) => replaceMusicStyleText(current, augmentMusicStyle(splitMusicStyleDirection(current).text, limits.styles_max), limits.styles_max)); clearQuote(); }} />
      <label htmlFor="custom-music-lyrics" className="sr-only">Original lyrics or structure</label>
      <textarea ref={editor} id="custom-music-lyrics" value={custom.draft.lyrics} onChange={event => { custom.update('lyrics', event.target.value); clearQuote(); }} maxLength={limits.lyrics_max} rows={4} className="block h-[clamp(8rem,calc(100dvh-43rem),20rem)] sm:h-[clamp(8rem,calc(100dvh-38rem),24rem)] min-h-[8rem] w-full flex-1 resize-none overflow-y-auto rounded-2xl border border-vx-border bg-vx-base px-4 py-3 font-vx-mono text-sm leading-6 focus:outline-none focus-visible:ring-2 focus-visible:ring-vx-accent" />
      <MusicCreateControlsRow instrumental={instrumental} locked={selectedModel?.instrumental_only} onInstrumental={value => { setInstrumental(value); setRightsConfirmed(false); updateDirection({ ...direction, voice: value ? 'Instrumental' : '' }); clearQuote(); }}
        durationText={`${durationSeconds}s`} duration={controls.duration_seconds && <MusicDurationField id="custom-music-duration" ariaLabel="Custom song duration" value={durationSeconds} onChange={event => { setDurationSeconds(Number(event.target.value)); clearQuote(); }} bounds={controls.duration_seconds} blockSeconds={controls.duration_price_block_seconds} />}
        modelText={selectedModel?.name} models={entitlements?.models?.length > 1 && <MusicModelChoices models={entitlements.models} selected={selectedModel?.id || custom.draft.model_id} custom onSelect={id => { custom.update('model_id', id); clearQuote(); }} />}
        style={<>
      <label className="block text-sm font-bold text-vx-fg-body">
        Working title <span className="font-normal text-vx-fg-muted">(optional)</span>
        <input value={custom.draft.title} onChange={(event) => { custom.update('title', event.target.value); clearQuote(); }} maxLength={limits.title_max} placeholder="Harbour Frame" className="mt-2 min-h-12 w-full rounded-xl border border-vx-border-boost bg-vx-base px-4 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
      </label>
      <MusicAdvancedDirectionFields value={direction} onChange={updateDirection} />
      <label className="block text-sm font-bold text-vx-fg-body">
        Style direction
        <textarea value={style.text} onChange={(event) => { const text = event.target.value; custom.update('styles', (current) => replaceMusicStyleText(current, text, limits.styles_max)); clearQuote(); }} maxLength={limits.styles_max} rows={3} placeholder="Warm piano, restrained percussion, 84 bpm" className="mt-2 w-full resize-y rounded-xl border border-vx-border-boost bg-vx-base px-4 py-3 text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
        <span className="mt-1 block text-end font-vx-mono text-xs font-normal text-vx-fg-faint">{custom.draft.styles.length}/{limits.styles_max}</span>
      </label>

      {directionError ? <p role="alert" className="text-sm text-vx-danger">{directionError}</p> : null}
        </>} />
      {instrumental ? <p className="text-xs text-vx-fg-muted">{t('app.music.suno.instrumentalPrivateNote')}</p> : null}
      {!instrumental ? <label className="flex min-h-11 items-center gap-2 text-xs text-vx-fg-body"><input type="checkbox" checked={rightsConfirmed} onChange={event => { setRightsConfirmed(event.target.checked); clearQuote(); }} className="h-5 w-5 shrink-0 accent-vx-accent" /><span>{t('app.music.suno.rights')}</span></label> : null}
      {assistant.proposal}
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

      {generationError ? <p role="alert" className="text-sm text-vx-danger">{generationError}</p> : null}
      {!customSupported ? (
        <section aria-label="Custom generation availability" className="rounded-2xl border border-vx-border bg-vx-base p-4 sm:p-5">
          <p className="font-vx-mono text-xs font-bold uppercase tracking-widest text-vx-money">Writing workspace ready</p>
          <h3 className="mt-2 font-vx text-xl font-black">{availableCustomModel ? 'Custom generation is already available.' : 'Custom generation is unavailable right now.'}</h3>
          <p className="mt-2 text-sm leading-6 text-vx-fg-muted">
            {availableCustomModel
              ? `Switch this draft to ${availableCustomModel.name} to review its exact quote and create one private track.`
              : 'Lyrics, style direction, titles, private revisions and the Chat handoff above still work. Your account or the verified provider may not currently support a Custom-ready model.'}
          </p>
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
      ) : null}
    </fieldset>
    <MusicCreateAction onSaveNow={custom.saveNow} request={request} ready={canQuoteCustom} review={reviewCustomQuote} custom={custom} context={{ title: custom.draft.title.trim() }} hasSharedSlot={hasSharedSlot} missing={!custom.draft.styles.trim() ? t('app.music.suno.hint.style_required') : !instrumental && !custom.draft.lyrics.trim() ? t('app.music.suno.hint.lyrics_required') : !instrumental && !rightsConfirmed ? t('app.music.suno.hint.rights_required') : ''} />
  </>;
}
