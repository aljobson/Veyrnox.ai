'use client';

import { useEffect, useState } from 'react';
import { getStoredUserId } from '../../../lib/authClient';
import { addToDraft, NEW_CHAT, readDraft } from '../../_lib/chatLocal';

import { clearMusicLyricHandoff, readMusicLyricHandoff, replaceMusicLyricSelection, writeMusicLyricHandoff } from './musicLyricHandoff';

import { buildMusicLyricAssistantPrompt, buildMusicLyricSelectionPrompt } from './musicWriting';

export function useMusicLyricsAssistant(custom, limits) {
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

  return { assistantRequest, setAssistantRequest, assistantBusy, assistantError, lyricistProfileId, setLyricistProfileId, openLyricAssistant, openSelectionAssistant, proposal: <>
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
  </> };
}
