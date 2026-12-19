'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { handleUse } from '../../../lib/accountHandle.js';
import { gatewayFetch } from './gateway';

const PATH = '/account/handle';
// A profile write refused by the handle rules (the routes return these as 409).
const REFUSAL_KEYS = {
  handle_consent_required: 'handle.refused.consent',
  handle_not_assigned: 'handle.refused.assigned',
  handle_unavailable_for_use: 'handle.refused.unavailable',
  handles_not_open: 'handle.error.closed',
};
const GRANT_KEYS = { handle_changed: 'handle.error.changed', handles_not_open: 'handle.error.closed', rate_limited: 'handle.error.rate' };
export const handleRefusalKey = code => (Object.hasOwn(REFUSAL_KEYS, String(code)) ? REFUSAL_KEYS[code] : undefined);

/** No clear answer came back, so the write may or may not have happened. */
export const isUncertain = reason => !(reason?.status >= 400 && reason.status < 500) || reason.code === 'account_changed';

/** The signed-in account's handle and where it may be shown. Writes throw, after re-reading the real state. */
export function useAccountHandle() {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  // A failed read keeps the last known state.
  const reload = useCallback(async () => {
    try { setSnapshot(await gatewayFetch(PATH, { promptOnAuth: false })); setError(''); }
    catch (reason) { setError(reason?.code || 'handle_unavailable'); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(reload, 0); return () => window.clearTimeout(timer); }, [reload]);

  const write = useCallback(async (path, method, body) => {
    try { return await gatewayFetch(path, { method, body: JSON.stringify(body) }); }
    catch (reason) { await reload(); throw reason; }
  }, [reload]);
  const setConsented = useCallback((surface, consented) => setSnapshot(current => ({
    ...current, surfaces: { ...current.surfaces, [surface]: { ...current.surfaces[surface], consented } },
  })), []);

  const claim = useCallback(async () => { setSnapshot(await write(PATH, 'POST', {})); }, [write]);
  const grant = useCallback(async (surface, handle) => {
    await write(`${PATH}/consent`, 'POST', { surface, expected_handle: handle });
    setConsented(surface, true);
  }, [write, setConsented]);
  const revoke = useCallback(async surface => {
    await write(`${PATH}/consent`, 'DELETE', { surface });
    setConsented(surface, false);
  }, [write, setConsented]);
  return { snapshot, error, reload, claim, grant, revoke };
}

/**
 * The handle steps of one profile form: ask permission, record it, then publish.
 * `submit(publish)` calls `publish(handle)`, which returns the failure or undefined. `handle` is null in `typed` mode.
 */
export function useHandleForm(surface) {
  const { snapshot, reload, claim, grant, revoke } = useAccountHandle();
  const { mode, handle, needsConsent } = handleUse(snapshot, surface);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const pending = useRef(null);

  const say = (key, tone = 'error', canWithdraw = false) => setNotice({ key, tone, canWithdraw });
  async function publishWith(publish) {
    const failure = await publish(handle);
    if (!failure) return;
    if (handleRefusalKey(failure.code)) await reload();
    else if (mode === 'assigned') say(isUncertain(failure) ? 'handle.after.uncertain' : 'handle.after.refused', 'error', true);
  }
  async function submit(publish) {
    if (busy || mode === 'create') return;
    setNotice(null);
    if (mode === 'assigned' && needsConsent) { pending.current = publish; setAsking(true); return; }
    await publishWith(publish);
  }
  async function allow() {
    const publish = pending.current;
    if (!publish) return;
    pending.current = null;
    setAsking(false); setBusy(true);
    try {
      try { await grant(surface, handle); }
      catch (reason) { say(GRANT_KEYS[reason?.code] || 'handle.error.grant'); return; }
      await publishWith(publish);
    } finally { setBusy(false); }
  }
  async function act(action, done, failed) {
    setBusy(true); setNotice(null);
    try { await action(); done?.(); } catch (reason) { failed(reason); } finally { setBusy(false); }
  }
  return {
    surface, mode, handle, needsConsent, asking, busy, notice, submit, allow,
    cancel: () => { pending.current = null; setAsking(false); },
    create: () => act(claim, null, reason => say(GRANT_KEYS[reason?.code] || 'handle.error.create')),
    withdraw: () => act(() => revoke(surface), () => say('handle.withdrawn', 'status'), () => say('handle.withdrawFailed', 'error', true)),
  };
}
