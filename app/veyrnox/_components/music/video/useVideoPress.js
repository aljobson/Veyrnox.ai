'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gatewayFetch, notifyBalanceChanged } from '../../../_lib/gateway';
import { createPressStore, onPressChange, pressVideo, resolvePress } from '../../../_lib/music/video/press.mjs';
import { clearPressedDraft } from './VideoDraft';

const storage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

/**
 * Pressing, and the presses of this account whose outcome is unknown (`pending`) or still on its way (`sending`).
 * `onAccepted(requestId)` runs once the press is known to have been bought; it returns true when the page stays.
 */
export function useVideoPress({ account, onAccepted }) {
  const store = useMemo(() => createPressStore(storage, account), [account]);
  const [saved, setSaved] = useState({ pending: [], sending: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [missing, setMissing] = useState(false);
  const alive = useRef(true);
  const accepted = useRef(onAccepted);
  useEffect(() => { accepted.current = onAccepted; });
  useEffect(() => {
    let timer;
    alive.current = true;
    const refresh = () => {
      const all = store.all();
      const sending = all.filter(store.isSending);
      setSaved({ pending: all.filter((press) => !sending.includes(press)), sending });
      window.clearTimeout(timer);
      if (sending.length) timer = window.setTimeout(refresh, Math.max(1000, Math.min(...sending.map(store.settlesIn)) + 100));
    };
    refresh();
    const stop = onPressChange(refresh);
    window.addEventListener('storage', refresh);
    return () => { alive.current = false; stop(); window.clearTimeout(timer); window.removeEventListener('storage', refresh); };
  }, [store]);

  const run = useCallback(async (work) => {
    setBusy(true); setError(null); setMissing(false);
    const result = await work();
    // Whether or not this page is still open: the form that was bought must not be offered again.
    if (result.kind === 'accepted') clearPressedDraft(account, result.quoteId);
    if (!['missing', 'busy'].includes(result.kind)) notifyBalanceChanged();
    if (!alive.current) return result;
    // Bought: the button stays shut while the page changes.
    if (result.kind === 'accepted' && accepted.current?.(result.requestId) !== true) return result;
    setBusy(false);
    if (result.kind === 'missing') setMissing(true);
    else setError(result.error ?? null);
    return result;
  }, [account]);

  return {
    pending: saved.pending, sending: saved.sending, busy, error, missing,
    clearError: useCallback(() => setError(null), []),
    press: useCallback((quote) => run(() => pressVideo({ quote, store, gateway: gatewayFetch })), [run, store]),
    retry: useCallback((press) => run(() => pressVideo({ saved: press, store, gateway: gatewayFetch })), [run, store]),
    check: useCallback((press) => run(() => resolvePress({ press, store, gateway: gatewayFetch })), [run, store]),
  };
}
