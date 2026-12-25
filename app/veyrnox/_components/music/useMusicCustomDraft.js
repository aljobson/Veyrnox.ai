'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway';
import { stripSongLanguageDirective } from '../../../../lib/musicSongLanguages.js';

const blankDraft = (modelId, providerContract = null) => ({
  id: null,
  provider_contract: providerContract,
  model_id: modelId || 'ace-step-1.5',
  lyrics: '',
  styles: '',
  title: '',
  song_language: 'auto',
  revision: 0,
  updated_at: null,
});

function unpackServerDraft(raw, fallbackContract, explicitLanguage) {
  const stripped = stripSongLanguageDirective(raw?.styles || '');
  return {
    ...raw,
    provider_contract: raw?.provider_contract || fallbackContract,
    styles: stripped.text,
    song_language: explicitLanguage || stripped.code || 'auto',
  };
}

function buildDraftPayload(current) {
  return {
    provider_contract: current.provider_contract,
    draft_id: current.id,
    revision: current.revision,
    model_id: current.model_id,
    lyrics: current.lyrics,
    styles: current.styles,
    title: current.title,
    ...(current.song_language !== undefined ? { song_language: current.song_language } : {}),
  };
}

// Music Pro is the only Custom target. A draft saved against the retired base offer is moved
// to Pro here and marked dirty so the change is saved; text, id and revision are kept.
const CUSTOM_MODEL_ID = 'ace-step-1.5';
const retargeted = (draft) => (draft.model_id === CUSTOM_MODEL_ID ? draft : { ...draft, model_id: CUSTOM_MODEL_ID });

const MERGE_FIELDS = ['model_id', 'lyrics', 'styles', 'title', 'song_language'];
const hasText = (draft) => ['lyrics', 'styles', 'title'].some((field) => String(draft?.[field] || '').trim());

function mergeDraft(base, local, server) {
  const merged = { ...server };
  const overlap = [];
  for (const field of MERGE_FIELDS) {
    const localChanged = local[field] !== base[field];
    const serverChanged = server[field] !== base[field];
    if (localChanged && serverChanged && local[field] !== server[field]) overlap.push(field);
    merged[field] = localChanged ? local[field] : server[field];
  }
  return { merged, overlap };
}

function draftError(reason) {
  if (reason?.code === 'no_token' || reason?.code === 'unauthenticated') return 'Sign in to keep this Custom draft across devices.';
  if (reason?.code === 'music_unavailable') return 'Custom draft storage is paused. Your text remains on this page.';
  if (reason?.code === 'model_unavailable') return 'That draft target is no longer available. Choose a current model.';
  if (reason?.code === 'network_error') return 'The draft could not reach the server. Your text remains on this page.';
  return 'The draft could not be saved. Your text remains on this page.';
}

export function useMusicCustomDraft({ active, defaultModelId = 'ace-step-1.5', providerContract = null, onContractStale = null }) {
  const [draft, setDraft] = useState(() => blankDraft(defaultModelId));
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(null);
  const [notice, setNotice] = useState('');
  const [needsReview, setNeedsReview] = useState(false);
  const [previousText, setPreviousText] = useState(null);
  const [restored, setRestored] = useState(false);
  const editSerial = useRef(0);
  const saving = useRef(false);
  const inFlight = useRef(null);
  const baseDraft = useRef(blankDraft(defaultModelId));
  const draftRef = useRef(blankDraft(defaultModelId));

  const load = useCallback(async () => {
    setStatus('loading');
    setLoadFailed(false);
    setError('');
    try {
      const result = await gatewayFetch('/music/drafts/custom');
      const next = result.draft
        ? unpackServerDraft(result.draft, result.provider_contract, result.song_language)
        : blankDraft(defaultModelId, result.provider_contract || providerContract);
      const target = retargeted(next);
      baseDraft.current = next;
      draftRef.current = target;
      setDraft(target);
      setLoaded(true);
      setLoadFailed(false);
      setDirty(target !== next);
      setRestored(Boolean(result.draft) && hasText(next));
      setConflict(null);
      setStatus('saved');
    } catch (reason) {
      setLoaded(true);
      setLoadFailed(true);
      setStatus('error');
      setError('draft_load_failed');
    }
  }, [defaultModelId, providerContract]);

  const refresh = useCallback(async (notifyContractChange = true) => {
    const local = draftRef.current;
    setError('');
    try {
      const result = await gatewayFetch('/music/drafts/custom');
      const server = result.draft
        ? unpackServerDraft(result.draft, result.provider_contract, result.song_language)
        : blankDraft(defaultModelId, result.provider_contract || providerContract);
      const target = retargeted(server);
      baseDraft.current = server;
      draftRef.current = target;
      editSerial.current += 1;
      setDraft(target);
      setLoaded(true);
      setLoadFailed(false);
      setConflict(null);
      setDirty(target !== server);
      setNeedsReview(true);
      setPreviousText({ title: local.title, lyrics: local.lyrics, styles: local.styles });
      setNotice('draft_refreshed');
      setStatus('saved');
      if (notifyContractChange) await onContractStale?.();
      return target;
    } catch {
      setError('contract_refresh_failed');
      setStatus('error');
      setDirty(true);
      return null;
    }
  }, [defaultModelId, onContractStale, providerContract]);

  // A save refused as stale only means the draft's identity moved on. Adopt the server's id,
  // contract and revision, but keep every character on screen: the next autosave writes it.
  const rebind = useCallback(async () => {
    setError('');
    try {
      const result = await gatewayFetch('/music/drafts/custom');
      const server = result.draft
        ? unpackServerDraft(result.draft, result.provider_contract, result.song_language)
        : blankDraft(defaultModelId, result.provider_contract || providerContract);
      baseDraft.current = server;
      editSerial.current += 1;
      setDraft((current) => {
        const next = {
          ...current,
          id: server.id,
          provider_contract: server.provider_contract,
          revision: server.revision,
          updated_at: server.updated_at,
        };
        draftRef.current = next;
        return next;
      });
      setConflict(null);
      setDirty(true);
      setStatus('unsaved');
      await onContractStale?.();
    } catch {
      setError('contract_refresh_failed');
      setStatus('error');
      setDirty(true);
    }
  }, [defaultModelId, onContractStale, providerContract]);

  useEffect(() => {
    if (!active || loaded) return undefined;
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [active, load, loaded]);

  const runSave = useCallback(async (payload, serial) => {
    saving.current = true;
    setStatus('saving');
    setError('');
    try {
      const result = await gatewayFetch('/music/drafts/custom', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      const savedDraft = unpackServerDraft(result.draft, payload.provider_contract, result.song_language);
      baseDraft.current = savedDraft;
      setDraft((current) => {
        const next = {
          ...current,
          id: savedDraft.id,
          provider_contract: savedDraft.provider_contract || current.provider_contract,
          revision: savedDraft.revision,
          updated_at: savedDraft.updated_at,
        };
        draftRef.current = next;
        return next;
      });
      if (serial === editSerial.current) {
        setDirty(false);
        setNeedsReview(false);
        setStatus('saved');
      } else {
        setDirty(true);
        setStatus('unsaved');
      }
      return savedDraft;
    } catch (reason) {
      if (['contract_stale', 'draft_stale'].includes(String(reason?.code || '').toLowerCase())) {
        await rebind();
      } else if (reason?.code === 'revision_conflict' && reason?.body?.draft) {
        const server = unpackServerDraft(
          reason.body.draft,
          payload.provider_contract || draftRef.current.provider_contract,
          reason.body.song_language,
        );
        const base = baseDraft.current;
        const local = draftRef.current;
        const resolution = mergeDraft(base, local, server);
        baseDraft.current = server;
        if (resolution.overlap.length === 0) {
          editSerial.current += 1;
          // Merge against the newest local state, so a keystroke that lands before React applies this wins.
          setDraft((current) => {
            const next = mergeDraft(base, current, server).merged;
            draftRef.current = next;
            return next;
          });
          setConflict(null);
          setDirty(true);
          setStatus('unsaved');
        } else {
          setConflict({ local, server, overlap: resolution.overlap });
          setDirty(false);
          setStatus('conflict');
        }
      } else {
        setError(draftError(reason));
        setStatus('error');
        setDirty(false);
      }
      return false;
    } finally {
      saving.current = false;
    }
  }, [rebind]);

  const savePayload = useCallback((payload, serial) => {
    if (saving.current) return Promise.resolve(false);
    const run = runSave(payload, serial);
    inFlight.current = { serial, run };
    return run;
  }, [runSave]);

  useEffect(() => {
    if (!loaded || !dirty || needsReview || conflict || saving.current) return undefined;
    const payload = buildDraftPayload(draft);
    const serial = editSerial.current;
    const timer = window.setTimeout(() => savePayload(payload, serial), 650);
    return () => window.clearTimeout(timer);
  }, [conflict, dirty, draft, loaded, needsReview, savePayload, status]);

  // `value` may be a function of the field's current text, so an edit is applied to the newest state.
  const update = useCallback((field, value) => {
    editSerial.current += 1;
    setNotice('');
    const resolve = (previous) => (typeof value === 'function' ? value(previous) : value);
    setDraft((current) => {
      const next = { ...current, [field]: resolve(current[field]) };
      draftRef.current = next;
      return next;
    });
    setConflict((current) => current ? {
      ...current,
      local: { ...current.local, [field]: resolve(current.local[field]) },
    } : null);
    setDirty(true);
    setNeedsReview(false);
    setError('');
    setStatus((current) => current === 'conflict' ? current : 'unsaved');
  }, []);

  const copyPreviousText = useCallback(() => {
    if (!previousText) return false;
    editSerial.current += 1;
    setDraft((current) => {
      const next = { ...current, ...previousText };
      draftRef.current = next;
      return next;
    });
    setPreviousText(null);
    setNotice('');
    setNeedsReview(false);
    setDirty(true);
    setStatus('unsaved');
    return true;
  }, [previousText]);

  const clearDraft = useCallback(() => {
    editSerial.current += 1;
    setDraft((current) => {
      const next = { ...current, lyrics: '', styles: '', title: '', song_language: 'auto' };
      draftRef.current = next;
      return next;
    });
    setRestored(false);
    setPreviousText(null);
    setNotice('');
    setNeedsReview(false);
    setDirty(true);
    setError('');
    setStatus('unsaved');
  }, []);

  const saveNow = useCallback(() => {
    if (!loaded || saving.current || conflict) return false;
    return savePayload(buildDraftPayload(draft), editSerial.current);
  }, [conflict, draft, loaded, savePayload]);

  const saveBeforeLeave = useCallback(async () => {
    if (!loaded || saving.current || conflict) return false;
    const serial = editSerial.current;
    const saved = await savePayload(buildDraftPayload(draftRef.current), serial);
    return Boolean(saved && serial === editSerial.current);
  }, [conflict, loaded, savePayload]);

  // True when nothing typed here would be lost with this page. A failed save and an open choice also clear `dirty`,
  // so only a finished save counts, and one that is still going is waited for.
  const readyToLeave = useCallback(async () => {
    if (!loaded || loadFailed || (status === 'saved' && !dirty)) return true;
    if (conflict) return false;
    const running = saving.current ? inFlight.current : null;
    const earlier = running ? await running.run : null;
    if (running && !earlier) return false;
    const serial = editSerial.current;
    if (running?.serial === serial) return true;
    const latest = draftRef.current;
    const saved = await savePayload(buildDraftPayload(earlier ? {
      ...latest, id: earlier.id, revision: earlier.revision, provider_contract: earlier.provider_contract || latest.provider_contract,
    } : latest), serial);
    return Boolean(saved && serial === editSerial.current);
  }, [conflict, dirty, loadFailed, loaded, savePayload, status]);

  const loadNewer = useCallback(() => {
    if (!conflict) return;
    baseDraft.current = conflict.server;
    draftRef.current = conflict.server;
    setDraft(conflict.server);
    setConflict(null);
    setDirty(false);
    setError('');
    setStatus('saved');
  }, [conflict]);

  const keepMine = useCallback(() => {
    if (!conflict) return;
    editSerial.current += 1;
    baseDraft.current = conflict.server;
    const next = { ...conflict.local, revision: conflict.server.revision, id: conflict.server.id };
    draftRef.current = next;
    setDraft(next);
    setConflict(null);
    setDirty(true);
    setError('');
    setStatus('unsaved');
  }, [conflict]);

  const retry = useCallback(() => {
    if (loadFailed) return load();
    if (!loaded) return load();
    setError('');
    setDirty(true);
    setStatus('unsaved');
  }, [load, loadFailed, loaded]);

  return {
    draft, loaded, loadFailed, dirty, status, error, conflict, notice, needsReview, previousText, restored,
    update, clearDraft, saveNow, saveBeforeLeave, readyToLeave, refresh, loadNewer, keepMine, copyPreviousText, retry,
  };
}
