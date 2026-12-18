'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getFreshAccessToken, getStoredUserId, onSessionChange } from '../../lib/authClient';
import { CREATE_DRAFT_STORAGE, cleanCreateDraft, fromSharedDraft, readCreateDraft, readCreateDraftAt, readCreateDraftRevision, reopenDraftSources, toSharedDraft, writeCreateDraft,
  hasCreateDraft, draftNeedsReattach, compareDrafts, readDraftAccountHold, writeDraftAccountHold, clearDraftAccountHold } from '../../../lib/createDraftRecovery';
import { createDraftFollower, fetchLibrarySync, fetchLibrarySyncForHandover, onDraftWriteResult } from './librarySync';
import { gatewayFetch } from './gateway';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { deviceStorage, markFirstRunHandoverApplied, readFirstRunHandover, wasFirstRunHandoverAppliedAfter, firstRunHandoverResolutionAfter, wasFirstRunHandoverResolvedRecently } from '../../../lib/firstRunHandover.js';
import { useFirstRunEnabled } from '../_components/FirstRunFlag';
import { useI18n } from '../../../components/I18nProvider';

const SIGNED_OUT = 'signed-out';
const actorSnapshot = () => getStoredUserId() || SIGNED_OUT;
const REMOTE_SAVE_MS = 1500;
const TOKEN_WAIT_MS = 8000; // the longest an ordinary restore waits for the session's access token
const RELEASE_READ_MS = 800; // after the last keystroke, before the fresh account read that may release a wait
// Replacement recovery keeps its existing stale-tab path; Keep holds live in tab storage instead.
const supersededAccounts = new Map();
// Another window of this account just claimed the handover: its words reach the account copy within seconds.
const OTHER_TAB_POLL_MS = 1500, OTHER_TAB_POLLS = 4;
const OTHER_TAB_NOTICE = 'Your words from before you signed up are open in your other tab. Nothing was generated.';
// Accounts whose handover this tab itself applied: the marker is then ours, not another tab's.
const appliedHere = new Set();
const sameWords = (a, b) => a.prompt === b.prompt && a.modelId === b.modelId;
const sameSharedDraft = (a, b) => {
  const kept = toSharedDraft(a), account = toSharedDraft(b);
  return !!kept && !!account && Object.keys(kept).length === Object.keys(account).length
    && Object.entries(kept).every(([key, value]) => Object.hasOwn(account, key) && value === account[key]);
};
// Settings chosen without words are the person's too, though they are not a draft worth a conflict choice.
const hasChoices = value => hasCreateDraft(value) || (!!value
  && !!(value.seed || value.negative?.trim() || value.voice || value.cinemaOn || value.characterOn || value.count > 1));
// Anything the person changed since the wait began, in any field the draft holds: the recorded `base` is the whole clean
// draft the wait started from (a hold without one is discarded when read). The model is left out: the page itself swaps
// its default model while its catalog loads (found in the browser check), which must not look like an edit or it would
// release a wait the person never touched. A model chosen without words is not a draft worth asking about.
const withoutModel = value => { const clean = cleanCreateDraft(value); if (clean) delete clean.modelId; return JSON.stringify(clean); };
const changedSinceWait = (value, hold) => !!value && !!hold?.base?.goal && withoutModel(value) !== withoutModel(hold.base);
const ownWords = changedSinceWait;
// `needsReattach`, when the page knows its model, says whether a placeholder sits in a slot that model shows; without
// it every slot in the draft counts.
export default function useCreateDraftRecovery({ draft, apply, reset, incoming, needsReattach }) {
  // A one-use arrival is a separate form, even after rejection, reload or a change of account.
  const privateForm = typeof location !== 'undefined' && new URLSearchParams(location.search).has('videoFit');
  const firstRun = useFirstRunEnabled();
  const { t } = useI18n();
  const actor = useSyncExternalStore(onSessionChange, actorSnapshot, () => null);
  const latest = useRef({ draft, apply, reset });
  const previousActor = useRef(null);
  const [loaded, setLoaded] = useState(null);
  const [status, setStatus] = useState('');
  const [choice, setChoice] = useState(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [found, setFound] = useState({ restored: false, keepsDraft: false });
  const [retry, setRetry] = useState(0);
  const [released, setReleased] = useState(0);
  const ordinaryKey = actor && !privateForm ? `${actor}:${retry}:${firstRun ? 1 : 0}` : null;
  const sessionKey = actor ? (privateForm ? `${actor}:private` : ordinaryKey) : null;
  const readyKey = useRef(null);
  const saveBlocked = useRef(false);
  const remoteOk = useRef(false);
  const keptHold = useRef(null);
  const releasedHold = useRef(null); // the wait this tab let go of when the account looked empty, until its first write lands
  const askedFor = useRef(null); // the edit a found account copy already made us ask about, so a flaky read cannot loop
  const follower = useRef(null); // one per account, kept across a retry
  useEffect(() => { latest.current = { draft, apply, reset }; });
  const release = () => { saveBlocked.current = false; setFailed(false); setBlocked(false); setStatus(''); };
  useEffect(() => {
    if (!actor) { readyKey.current = null; return; }
    let cancelled = false;
    let cancelVisibilityWait = () => {};
    let cancelChoice = () => {};
    const inactive = () => cancelled || actorSnapshot() !== actor;
    readyKey.current = null;
    saveBlocked.current = false;
    keptHold.current = null; releasedHold.current = null;
    remoteOk.current = false;
    setLoaded(null); setChoice(null);
    setSaved(false); setFailed(false); setBlocked(false);
    const restoringRetry = previousActor.current === actor && retry > 0;
    if (previousActor.current && previousActor.current !== actor) latest.current.reset();
    if (previousActor.current !== actor) follower.current = createDraftFollower();
    previousActor.current = actor;
    if (privateForm) {
      setLoaded(sessionKey);
      return;
    }
    const restore = async () => {
      const recoverySince = Date.now();
      let handover = firstRun && !incoming.current ? readFirstRunHandover(deviceStorage(), actor) : null;
      let superseded = false, keptElsewhere = false, replacementElsewhere = false;
      const discardSuperseded = () => {
        superseded = true;
        supersededAccounts.set(actor, null);
        try { sessionStorage.removeItem(`${CREATE_DRAFT_STORAGE}:${actor}`); } catch { /* Storage disabled. */ }
      };
      if (handover && document.visibilityState === 'hidden') {
        await new Promise(resolve => {
          const finish = () => { document.removeEventListener('visibilitychange', visible); resolve(); };
          const visible = () => { if (document.visibilityState !== 'hidden') finish(); };
          cancelVisibilityWait = finish;
          document.addEventListener('visibilitychange', visible);
        });
        if (inactive()) return;
        handover = readFirstRunHandover(deviceStorage(), actor);
        const resolution = firstRunHandoverResolutionAfter(deviceStorage(), actor, recoverySince);
        if (resolution) {
          handover = null;
          if (resolution === 'replaced') replacementElsewhere = true;
          else keptElsewhere = true;
        }
      }
      let tabDraft = null, tabRevision = null, staleTabDraft = false, heldTabDraft = false, tabHold = null;
      if (!superseded) {
        try {
          tabDraft = readCreateDraft(sessionStorage, actor);
          tabHold = firstRun && tabDraft ? readDraftAccountHold(sessionStorage, actor) : null;
          heldTabDraft = !!tabHold;
          const savedAt = firstRun ? readCreateDraftAt(sessionStorage, actor) : null;
          tabRevision = firstRun ? readCreateDraftRevision(sessionStorage, actor) : null;
          const replacedAfterDraft = savedAt !== null && firstRunHandoverResolutionAfter(deviceStorage(), actor, savedAt) === 'replaced';
          staleTabDraft = replacedAfterDraft && wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, savedAt, Date.now(), tabRevision);
          if (replacedAfterDraft && !staleTabDraft && hasCreateDraft(tabDraft)) keptElsewhere = true;
        } catch { /* Storage disabled. */ }
      }
      if (replacementElsewhere) {
        if (!hasCreateDraft(tabDraft) || wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, recoverySince, Date.now(), tabRevision)) {
          discardSuperseded(); tabDraft = null;
        }
        else keptElsewhere = true;
      }
      if (staleTabDraft) supersededAccounts.set(actor, null);
      const wanted = internalModelId(new URLSearchParams(location.search).get('model'));
      let remote = { kind: 'unavailable' };
      if (!incoming.current) {
        // A fresh tab holds only session metadata until the cookie refresh answers; reading before then finds nothing to ask.
        // Without a handover the wait is bounded: a refresh that never answers must not hold the form back.
        let tokenTimedOut = false;
        if (handover || actor !== 'signed-out') {
          const token = getFreshAccessToken();
          if (handover) await token;
          else tokenTimedOut = await Promise.race([token.then(() => false, () => false), new Promise(resolve => setTimeout(() => resolve(true), TOKEN_WAIT_MS))]);
          if (inactive()) return;
        }
        // The read waits on that same token again, so once the wait gave up it is not started: the account stays unread.
        if (!tokenTimedOut) {
          remote = await (handover ? fetchLibrarySyncForHandover() : fetchLibrarySync());
          if (inactive()) return;
        }
        remoteOk.current = remote.kind === 'ok';
      }
      // Keep the raw copies for conflicts; only a non-stale held tab draft bypasses the ordinary link filter.
      const waitedAccountDraft = tabHold?.waitsForAccount && remote.kind === 'ok' ? fromSharedDraft(remote.draft) : null;
      // Words typed into this tab while it waited are the person's: an arriving account copy that differs asks first.
      // On a retry in the same document the live form is the person's, not the possibly older stored snapshot.
      const ownTab = restoringRetry && tabDraft ? { ...tabDraft, ...latest.current.draft } : tabDraft;
      const waitedConflict = !!waitedAccountDraft && !handover && !staleTabDraft && ownWords(ownTab, tabHold)
        && !compareDrafts(ownTab, waitedAccountDraft, tabHold.base).same;
      let waitedAnswer = null;
      const ordinaryDraft = () => {
        let value = incoming.current || ((!heldTabDraft || staleTabDraft) && !keptElsewhere && wanted && tabDraft?.modelId !== wanted) ? null : tabDraft;
        if (waitedAccountDraft && !waitedConflict) value = waitedAccountDraft;
        if ((!value || staleTabDraft) && !incoming.current && !wanted && remote.kind === 'ok') value = fromSharedDraft(remote.draft) || value;
        return value;
      };
      let saved = ordinaryDraft(), resolution = 'replaced', lostHandover = false;
      if (waitedConflict && !incoming.current) {
        waitedAnswer = await new Promise(resolve => {
          let answered = false;
          const finish = value => { if (!answered) { answered = true; resolve(value); } };
          cancelChoice = () => finish(null);
          setChoice({ actor, tab: ownTab, account: waitedAccountDraft, handover: null, untouched: tabHold.base,
            keep: () => finish('kept'), useNew: () => finish('replaced') });
        });
        if (inactive() || !waitedAnswer) return;
        setChoice(null);
        saved = waitedAnswer === 'replaced' ? waitedAccountDraft : tabDraft;
      }
      const yieldToResolution = async () => {
        const resolved = handover && firstRunHandoverResolutionAfter(deviceStorage(), actor, recoverySince);
        if (!resolved) return false;
        handover = null; lostHandover = true;
        if (resolved === 'replaced') {
          const ownsTabDraft = wasFirstRunHandoverAppliedAfter(deviceStorage(), actor, recoverySince, Date.now(), tabRevision);
          if (!hasCreateDraft(tabDraft) || ownsTabDraft) {
            discardSuperseded(); tabDraft = null;
            remoteOk.current = false;
            remote = await fetchLibrarySync();
            if (inactive()) return true;
            remoteOk.current = remote.kind === 'ok';
            saved = !incoming.current && !wanted && remote.kind === 'ok' ? fromSharedDraft(remote.draft) : null;
          } else {
            keptElsewhere = true; staleTabDraft = false;
            supersededAccounts.delete(actor);
            saved = ordinaryDraft();
          }
        } else {
          keptElsewhere = true; staleTabDraft = false;
          supersededAccounts.delete(actor);
          saved = ordinaryDraft();
        }
        return true;
      };
      await yieldToResolution();
      if (inactive()) return;
      const unread = handover && !['ok', 'off'].includes(remote.kind);
      if (unread) handover = null; // Leave the stored handover untouched for a reload.
      if (handover) {
        const accountDraft = fromSharedDraft(remote.draft);
        const copies = [tabDraft, accountDraft].filter(hasCreateDraft);
        if (copies.length && copies.every(value => sameWords(value, handover))) {
          saved = copies[0]; resolution = 'kept';
        } else if (copies.length) {
          const answer = await new Promise(resolve => {
            let answered = false;
            const finish = value => {
              if (answered) return;
              answered = true; resolve(value);
            };
            cancelChoice = () => finish(null);
            setChoice({ actor, tab: hasCreateDraft(tabDraft) ? tabDraft : null,
              account: hasCreateDraft(accountDraft) ? accountDraft : null, handover,
              keep: () => finish('kept'), useNew: () => finish('replaced') });
          });
          if (inactive() || !answer) return;
          setChoice(null);
          await yieldToResolution();
          if (inactive()) return;
          if (handover) { resolution = answer; saved = copies[0]; }
        }
        if (handover && resolution === 'replaced') saved = cleanCreateDraft({ modelId: handover.modelId, goal: handover.kind, prompt: handover.prompt });
      }
      // A tab with no draft of its own, opened after another tab claimed the handover, waits briefly for the account
      // copy that tab saves. It only fills an empty form: a draft here is never replaced, and nothing is submitted.
      let otherTab = false;
      if (!saved && !handover && !incoming.current && firstRun && !wanted && !appliedHere.has(actor)
        && wasFirstRunHandoverResolvedRecently(deviceStorage(), actor, undefined, Date.now())) {
        // The marker belongs to the other tab even when account-draft sync is off or temporarily unreadable. Poll only
        // while reads work, but always keep the fallback notice and write hold when no account copy can be recovered.
        // A tab that read the handover first and lost to the other tab polls too.
        for (let poll = 0; remote.kind === 'ok' && poll < OTHER_TAB_POLLS && !saved; poll += 1) {
          await new Promise(resolve => setTimeout(resolve, OTHER_TAB_POLL_MS));
          if (inactive()) return;
          remote = await fetchLibrarySync();
          if (inactive()) return;
          remoteOk.current = remote.kind === 'ok';
          if (remote.kind !== 'ok') break;
          saved = fromSharedDraft(remote.draft);
        }
        otherTab = !saved;
      }
      if (saved) setStatus('Restoring this tab’s draft…');
      let sources = saved ? await reopenDraftSources(saved.sources, gatewayFetch) : null;
      if (inactive()) return;
      // The final marker check and apply must share one synchronous run when no other window won.
      const resolved = handover && firstRunHandoverResolutionAfter(deviceStorage(), actor, recoverySince);
      if (resolved) {
        await yieldToResolution();
        if (inactive()) return;
        sources = saved ? await reopenDraftSources(saved.sources, gatewayFetch) : null;
        if (inactive()) return;
      }
      try { keptHold.current = readDraftAccountHold(sessionStorage, actor); } catch { /* Storage disabled. */ }
      if (waitedAnswer === 'kept') {
        // Keep is the ordinary Keep: the account copy stays as it is until this tab's words change.
        keptHold.current = { owner: actor, prompt: ownTab.prompt };
        try { writeDraftAccountHold(sessionStorage, actor, ownTab.prompt); } catch { /* Storage disabled. */ }
      } else if (saved && waitedAccountDraft && keptHold.current?.waitsForAccount) {
        keptHold.current = null;
        try { clearDraftAccountHold(sessionStorage, actor); } catch { /* Storage disabled. */ }
      }
      // A saved copy counts even when this form does not show it: an account copy that could not be read may be one.
      const restored = hasChoices(saved);
      const foundDraft = () => setFound({ restored, keepsDraft: restored || otherTab || !!unread || !!handover || !!keptHold.current || hasChoices(tabDraft) || !!remote.draftUnreadable
        || (remote.kind === 'ok' ? hasCreateDraft(fromSharedDraft(remote.draft)) : remote.kind === 'unavailable' && !remote.off && !incoming.current && actor !== 'signed-out') });
      const holdPrompt = saved ? saved.prompt : latest.current.draft.prompt;
      // Skipped restoration makes the untouched form the hold baseline, not an edit.
      if (keptElsewhere || otherTab || (keptHold.current && !saved)) {
        const waitsForAccount = otherTab || keptHold.current?.waitsForAccount === true;
        // A form with no model yet (the catalog has not answered) has no clean draft; a hold is never written without a base,
        // because one without is discarded when read.
        const formNow = saved || latest.current.draft;
        const base = waitsForAccount ? (keptHold.current?.base ?? cleanCreateDraft(formNow) ?? cleanCreateDraft({ ...formNow, modelId: 'unset' })) : null;
        keptHold.current = { owner: actor, prompt: holdPrompt, ...(waitsForAccount ? { waitsForAccount: true, ...(base ? { base } : {}) } : {}) };
        try { writeDraftAccountHold(sessionStorage, actor, holdPrompt, { waitsForAccount, base }); } catch { /* Storage disabled. */ }
      }
      if (!saved) {
        if (supersededAccounts.has(actor)) supersededAccounts.set(actor, latest.current.draft.prompt);
        setStatus(unread ? 'app.create.draftChoice.waiting' : otherTab ? OTHER_TAB_NOTICE : ''); foundDraft();
        readyKey.current = ordinaryKey;
        setLoaded(ordinaryKey);
        return;
      }
      const { restored: reopened, failed } = sources;
      const recovered = restoringRetry && !lostHandover && !handover && waitedAnswer !== 'replaced' ? { ...saved, ...latest.current.draft } : saved;
      latest.current.apply(recovered, reopened);
      follower.current.restored(toSharedDraft(recovered));
      if (handover) {
        supersededAccounts.delete(actor);
        const accountDraft = fromSharedDraft(remote.draft);
        if (resolution === 'kept' && accountDraft && !sameSharedDraft(recovered, accountDraft)) {
          keptHold.current = { owner: actor, prompt: recovered.prompt };
          try { writeDraftAccountHold(sessionStorage, actor, recovered.prompt); } catch { /* Storage disabled. */ }
        } else {
          keptHold.current = null;
          try { clearDraftAccountHold(sessionStorage, actor); } catch { /* Storage disabled. */ }
        }
        markFirstRunHandoverApplied(deviceStorage(), actor, Date.now(), resolution, tabRevision);
        appliedHere.add(actor);
      } else if (supersededAccounts.has(actor)) supersededAccounts.set(actor, recovered.prompt);
      saveBlocked.current = failed.length > 0 || saved.needsUpload;
      setFailed(failed.length > 0); setBlocked(saveBlocked.current);
      setStatus(unread ? 'app.create.draftChoice.waiting' : failed.length ? 'app.create.draftRecovery.sourcesFailed'
        : saved.needsUpload ? 'app.create.draftRecovery.reattachUploads'
        : actor === SIGNED_OUT ? '' : 'app.create.draftRecovery.restored');
      foundDraft();
      readyKey.current = ordinaryKey;
      setLoaded(ordinaryKey);
    };
    void restore();
    return () => { cancelled = true; readyKey.current = null; cancelVisibilityWait(); cancelChoice(); };
  }, [actor, retry, incoming, firstRun, privateForm, ordinaryKey, sessionKey]);
  useEffect(() => {
    if (!ordinaryKey || loaded !== ordinaryKey || readyKey.current !== ordinaryKey || actorSnapshot() !== actor) return;
    // A one-use video transfer must not displace a saved draft, including on a session change.
    if (privateForm || typeof incoming.current === 'function') return;
    if (keptHold.current && !keptHold.current.waitsForAccount && draft.prompt !== keptHold.current.prompt) {
      keptHold.current = null;
      try { clearDraftAccountHold(sessionStorage, actor); } catch { /* Storage disabled. */ }
    }
    // The block lasts only while a placeholder is still in the form: removing it, by any control or by a model switch
    // that drops its slot, lets Generate and saving resume (paid QA 2026-12-06).
    if (saveBlocked.current && !(needsReattach ?? draftNeedsReattach(draft))) release();
    if (saveBlocked.current) return;
    if (supersededAccounts.has(actor) && draft.prompt !== supersededAccounts.get(actor)) supersededAccounts.delete(actor);
    try {
      const preserveRevision = supersededAccounts.has(actor);
      const savedAt = preserveRevision ? readCreateDraftAt(sessionStorage, actor) : null;
      setSaved(writeCreateDraft(sessionStorage, actor, draft, savedAt ?? Date.now(), { preserveRevision }));
    } catch { setSaved(false); }
    if (!remoteOk.current || supersededAccounts.has(actor) || keptHold.current) return undefined;
    const timer = setTimeout(() => {
      if (readyKey.current !== ordinaryKey || actorSnapshot() !== actor || supersededAccounts.has(actor) || keptHold.current) return;
      void follower.current.follow(toSharedDraft(draft));
    }, REMOTE_SAVE_MS);
    return () => clearTimeout(timer);
  }, [actor, ordinaryKey, loaded, draft, released, needsReattach, privateForm]);
  // Editing a tab that waits for the other tab's account copy releases the wait only while the account copy is still
  // empty, read fresh now. A copy that has appeared is never overwritten: recovery runs again and asks.
  useEffect(() => {
    if (!ordinaryKey || loaded !== ordinaryKey || readyKey.current !== ordinaryKey || !firstRun) return undefined;
    const hold = keptHold.current;
    const live = hold?.waitsForAccount ? cleanCreateDraft(draft) : null;
    const edit = live ? `${actor}:${JSON.stringify(live)}` : null;
    if (!edit || !changedSinceWait(live, hold) || askedFor.current === edit) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const read = await fetchLibrarySyncForHandover(); // the strict reader: only a well-formed empty account counts as empty
      if (cancelled || readyKey.current !== ordinaryKey || actorSnapshot() !== actor || keptHold.current !== hold) return;
      if (read.kind !== 'ok' || read.draftUnreadable) return;
      if (fromSharedDraft(read.draft)) { askedFor.current = edit; setRetry(value => value + 1); return; }
      releasedHold.current = hold; keptHold.current = null;
      try { clearDraftAccountHold(sessionStorage, actor); } catch { /* Storage disabled. */ }
      remoteOk.current = true;
      setReleased(value => value + 1);
    }, RELEASE_READ_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [actor, ordinaryKey, loaded, firstRun, draft]);
  // The released wait raced: another tab saved between the empty read and this tab's first write, and the server refused
  // the stale write. Put the wait back and run recovery again, so the person is asked and neither copy is overwritten.
  useEffect(() => {
    if (!actor || !firstRun) return undefined;
    return onDraftWriteResult((id, accepted) => {
      const hold = releasedHold.current;
      if (id !== actor || !hold || actorSnapshot() !== actor) return;
      releasedHold.current = null; // only the first write after a release can be the race
      if (accepted) return;
      try { writeDraftAccountHold(sessionStorage, actor, hold.prompt, { waitsForAccount: true, base: hold.base }); } catch { /* Storage disabled. */ }
      setRetry(value => value + 1);
    });
  }, [actor, firstRun]);
  return { restoring: !sessionKey || loaded !== sessionKey, restored: found.restored, keepsDraft: found.keepsDraft, choice: choice?.actor === actor ? choice : null,
    status: status.startsWith('app.create.') ? t(status) : status, saved, failed, blocked,
    retry: () => setRetry(value => value + 1),
    sourceEdited: release,
    attached: Object.values(draft?.sources ?? {}).some(value => Array.isArray(value) ? value.length > 0 : Boolean(value)),
    keepIdea() {
      if (!saved || !actor || actorSnapshot() !== actor) return false;
      const current = cleanCreateDraft(draft);
      return Boolean(current && JSON.stringify(readCreateDraft(sessionStorage, actor)) === JSON.stringify(current));
    },
  };
}
