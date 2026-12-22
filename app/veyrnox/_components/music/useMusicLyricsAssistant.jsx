'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getStoredUserId } from '../../../lib/authClient';
import { addToDraft, NEW_CHAT, readDraft } from '../../_lib/chatLocal';

import { clearMusicLyricHandoff, readMusicLyricHandoff, replaceMusicLyricSelection, writeMusicLyricHandoff } from './musicLyricHandoff';

import { buildMusicLyricAssistantPrompt, buildMusicLyricSelectionPrompt } from './musicWriting';

export function useMusicLyricsAssistant(custom, limits) {
  const { t } = useI18n();
  const [assistantRequest, setAssistantRequest] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState('');
  const [lyricHandoff, setLyricHandoff] = useState(null);
  const [lyricistProfileId, setLyricistProfileId] = useState('');
  useEffect(() => {
    if (!custom.loaded) return;
    const userId = getStoredUserId();
    let storage = null;
    try { storage = window.sessionStorage; } catch {}
    const context = readMusicLyricHandoff(storage, userId);
    setLyricHandoff(context?.proposal ? context : null);
  }, [custom.loaded]);
  async function launchLyricAssistant({ request, prompt, selection = null }) {
    if (!prompt) return;
    setAssistantBusy(true);
    setAssistantError('');
    let sourceDraft = custom.draft;
    if (custom.dirty) {
      sourceDraft = await custom.saveNow();
      if (!sourceDraft) {
        setAssistantBusy(false);
        setAssistantError(t('app.music.suno.lyricsMode.saveFirst'));
        return;
      }
    }
    const userId = getStoredUserId();
    let storage = null; let handoffStorage = null;
    try { storage = window.localStorage; handoffStorage = window.sessionStorage; } catch {}
    if (!userId || !storage || !handoffStorage) {
      setAssistantBusy(false);
      setAssistantError(t('app.music.suno.lyricsMode.signInAgain'));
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
      setAssistantError(t('app.music.suno.lyricsMode.noReturnPath'));
      return;
    }
    addToDraft(storage, userId, NEW_CHAT, prompt);
    if (!readDraft(storage, userId, NEW_CHAT).includes(prompt)) {
      clearMusicLyricHandoff(handoffStorage);
      setAssistantBusy(false);
      setAssistantError(t('app.music.suno.lyricsMode.noChatDraft'));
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

  return { assistantRequest, setAssistantRequest, assistantBusy, assistantError, lyricistProfileId, setLyricistProfileId, openLyricAssistant, openSelectionAssistant, proposal: <>
      {lyricHandoff?.proposal ? (
        <section aria-label={t('app.music.suno.lyricsMode.reviewLabel')} className="rounded-2xl border border-vx-accent bg-vx-accent/[0.06] p-4">
          <p className="text-sm font-semibold text-vx-accent">{t('app.music.suno.lyricsMode.returned')}</p>
          <h3 className="mt-1 font-vx text-xl font-black">{lyricHandoff.mode === 'selection' ? t('app.music.suno.lyricsMode.reviewSelection') : t('app.music.suno.lyricsMode.reviewDraft')}</h3>
          {custom.draft.lyrics !== lyricHandoff.source_lyrics ? <p role="status" className="mt-2 text-sm text-vx-danger">{t('app.music.suno.lyricsMode.changed')} {lyricHandoff.mode === 'selection' ? t('app.music.suno.lyricsMode.rangeMoved') : t('app.music.suno.lyricsMode.compare')}</p> : <p className="mt-2 text-sm text-vx-fg-muted">{t('app.music.suno.lyricsMode.nothingChanged')}</p>}
          <label className="mt-4 block text-sm font-bold text-vx-fg-body">{lyricHandoff.mode === 'selection' ? t('app.music.suno.lyricsMode.replacementLines') : t('app.music.suno.lyricsMode.proposal')}
            <textarea readOnly value={lyricHandoff.proposal} rows={10} className="mt-2 w-full resize-y rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-vx-mono text-sm leading-6 text-vx-fg" />
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={applyLyricProposal} disabled={lyricHandoff.mode === 'selection' && custom.draft.lyrics !== lyricHandoff.source_lyrics} className="min-h-10 rounded-full bg-vx-accent px-4 text-sm font-bold text-vx-accent-ink disabled:opacity-40">{lyricHandoff.mode === 'selection' ? t('app.music.suno.lyricsMode.applySelection') : t('app.music.suno.lyricsMode.applyDraft')}</button>
            <button type="button" onClick={discardLyricProposal} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold">{t('app.music.suno.lyricsMode.discard')}</button>
          </div>
        </section>
      ) : null}
  </> };
}
