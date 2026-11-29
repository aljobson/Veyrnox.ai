'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getFreshAccessToken, getStoredUserId, onSessionChange } from '../../lib/authClient';
import { CREATE_DRAFT_STORAGE, cleanCreateDraft, fromSharedDraft, readCreateDraft, readCreateDraftAt, reopenDraftSources, toSharedDraft, writeCreateDraft } from '../../../lib/createDraftRecovery';
import { clearRemoteDraft, fetchLibrarySync, pushDraft } from './librarySync';
import { gatewayFetch } from './gateway';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { deviceStorage, markFirstRunHandoverApplied, readFirstRunHandover, wasFirstRunHandoverAppliedAfter } from '../../../lib/firstRunHandover.js';
import { useFirstRunEnabled } from '../_components/FirstRunFlag';

const actorSnapshot = () => getStoredUserId() || 'signed-out';
// The account copy of the draft (ADR-0340) is written a moment after the last change, so typing does not send a request per key.
const REMOTE_SAVE_MS = 1500;
// Keep each superseded account's recovery prompt across sign-out/remount; only new words release its write block.
const supersededAccounts = new Map();
export default function useCreateDraftRecovery({ draft, apply, reset, incoming }) {
  const firstRun = useFirstRunEnabled(); // ADR-0380
  const actor = useSyncExternalStore(onSessionChange, actorSnapshot, () => null);
  const latest = useRef({ draft, apply, reset });
  const previousActor = useRef(null);
  const [loaded, setLoaded] = useState(null);
  const [status, setStatus] = useState('');
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [retry, setRetry] = useState(0);
  const saveBlocked = useRef(false);
  const remoteOk = useRef(false); // true once the account copy has answered for this account
  useEffect(() => { latest.current = { draft, apply, reset }; });
  useEffect(() => {
    if (!actor) return;
    let cancelled = false;
    let cancelVisibilityWait = () => {};
    saveBlocked.current = false;
    setLoaded(null);
    setSaved(false);
    setFailed(false); setBlocked(false);
    const restoringRetry = previousActor.current === actor && retry > 0;
    if (previousActor.current && previousActor.current !== actor) latest.current.reset();
    previousActor.current = actor;
    const restore = async () => {
      const recoverySince = Date.now();
      // Check before either draft: an older hidden tab must yield to the visible callback destination.
      let handover = firstRun && !incoming.current ? readFirstRunHandover(deviceStorage(), actor) : null;
      let superseded = false;
      if (handover && document.visibilityState === 'hidden') {
        const waitingSince = Date.now();
        await new Promise(resolve => {
          const finish = () => { document.removeEventListener('visibilitychange', visible); resolve(); };
          const visible = () => { if (document.visibilityState !== 'hidden') finish(); };
          cancelVisibilityWait = finish;
          document.addEventListener('visibilitychange', visible);
        });
        if (cancelled || actorSnapshot() !== actor) return;
        handover = readFirstRunHandover(deviceStorage(), actor);
        if (!handover && wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, waitingSince)) {
          superseded = true;
          supersededAccounts.set(actor, null);
          try { sessionStorage.removeItem(`${CREATE_DRAFT_STORAGE}:${actor}`); } catch { /* Storage disabled. */ }
        }
      }
      let saved;
      let staleTabDraft = false;
      if (!superseded) {
        try {
          saved = readCreateDraft(sessionStorage, actor);
          const savedAt = firstRun ? readCreateDraftAt(sessionStorage, actor) : null;
          staleTabDraft = savedAt !== null && wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, savedAt);
        } catch { /* Storage disabled. */ }
      }
      // A handover may already be gone before this tab starts recovery. Keep its words as a fallback only.
      if (staleTabDraft) supersededAccounts.set(actor, null);
      const wanted = internalModelId(new URLSearchParams(location.search).get('model'));
      if (incoming.current || (wanted && saved?.modelId !== wanted)) saved = null;
      // Nothing in this tab: the account's draft (words and settings only), if the phone or another tab left one.
      remoteOk.current = false;
      if (!incoming.current) {
        if (handover) {
          await getFreshAccessToken();
          if (cancelled || actorSnapshot() !== actor) return;
        }
        const remote = await fetchLibrarySync();
        if (cancelled || actorSnapshot() !== actor) return;
        remoteOk.current = remote.kind === 'ok';
        if ((!saved || staleTabDraft) && !wanted && remote.kind === 'ok') saved = fromSharedDraft(remote.draft) || saved;
      }
      // ADR-0380: words written before sign-up are the newer intent, so they replace this tab's and the account's draft.
      if (handover) saved = cleanCreateDraft({ modelId: handover.modelId, goal: handover.kind, prompt: handover.prompt });
      if (saved) setStatus('Restoring this tab’s draft…');
      let sources = saved ? await reopenDraftSources(saved.sources, gatewayFetch) : null;
      if (cancelled || actorSnapshot() !== actor) return;
      // Check after the last await, in the same synchronous run as apply and its marker.
      const lostHandover = handover && wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, recoverySince);
      if (lostHandover) {
        handover = null;
        supersededAccounts.set(actor, null);
        try { sessionStorage.removeItem(`${CREATE_DRAFT_STORAGE}:${actor}`); } catch { /* Storage disabled. */ }
        // The earlier account response may predate the winning window's edits.
        remoteOk.current = false;
        const remote = await fetchLibrarySync();
        if (cancelled || actorSnapshot() !== actor) return;
        remoteOk.current = remote.kind === 'ok';
        saved = !incoming.current && !wanted && remote.kind === 'ok' ? fromSharedDraft(remote.draft) : null;
        sources = saved ? await reopenDraftSources(saved.sources, gatewayFetch) : null;
        if (cancelled || actorSnapshot() !== actor) return;
      }
      if (!saved) {
        if (!cancelled) {
          if (supersededAccounts.has(actor)) supersededAccounts.set(actor, latest.current.draft.prompt);
          setStatus(''); setLoaded(actor);
        }
        return;
      }
      const { restored, failed } = sources;
      const recovered = restoringRetry && !lostHandover ? { ...saved, ...latest.current.draft } : saved;
      latest.current.apply(recovered, restored);
      if (handover) supersededAccounts.delete(actor);
      else if (supersededAccounts.has(actor)) supersededAccounts.set(actor, recovered.prompt);
      if (handover) markFirstRunHandoverApplied(deviceStorage(), actor); // Read once: gone only after the form holds it.
      saveBlocked.current = failed.length > 0 || saved.needsUpload;
      setFailed(failed.length > 0); setBlocked(saveBlocked.current);
      setStatus(failed.length ? 'Some saved Library sources could not reopen. Retry recovery or choose them again; nothing was generated.'
        : saved.needsUpload ? 'Settings restored. Reattach local uploads before continuing; Library sources have been reopened.'
        : 'Draft restored for this account. Review the current price and confirm source rights yourself before generating.');
      setLoaded(actor);
    };
    void restore();
    return () => { cancelled = true; cancelVisibilityWait(); };
  }, [actor, retry, incoming, firstRun]);
  useEffect(() => {
    if (!actor || loaded !== actor || saveBlocked.current) return;
    if (supersededAccounts.has(actor) && draft.prompt !== supersededAccounts.get(actor)) supersededAccounts.delete(actor);
    try {
      // Settings and recovery must not make superseded words look newer after a reload.
      const savedAt = supersededAccounts.has(actor) ? readCreateDraftAt(sessionStorage, actor) : null;
      setSaved(writeCreateDraft(sessionStorage, actor, draft, savedAt ?? Date.now()));
    } catch { setSaved(false); }
    if (!remoteOk.current || supersededAccounts.has(actor)) return undefined;
    const timer = setTimeout(() => {
      if (actorSnapshot() !== actor || supersededAccounts.has(actor)) return;
      const shared = toSharedDraft(draft);
      void (shared ? pushDraft(shared) : clearRemoteDraft());
    }, REMOTE_SAVE_MS);
    return () => clearTimeout(timer);
  }, [actor, loaded, draft]);
  return { restoring: loaded !== actor || !actor, status, saved, failed, blocked,
    retry: () => setRetry(value => value + 1),
    sourceEdited: () => { saveBlocked.current = false; setFailed(false); setBlocked(false); setStatus(''); },
  };
}
