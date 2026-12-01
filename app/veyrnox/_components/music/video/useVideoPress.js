'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getStoredUserId } from '../../../../lib/authClient';
import { gatewayFetch, notifyBalanceChanged } from '../../../_lib/gateway';
import { createPressStore, gatewayFor, onPressChange, pressVideo, resolvePress } from '../../../_lib/music/video/press.mjs';

const storage = {
  get length() { return window.localStorage.length; },
  key: (i) => window.localStorage.key(i),
  getItem: (name) => window.localStorage.getItem(name),
  setItem: (name, value) => window.localStorage.setItem(name, value),
  removeItem: (name) => window.localStorage.removeItem(name),
};
export const videoPressStore = (account) => createPressStore(storage, account);

/**
 * Pressing, and the presses of this account whose outcome is unknown (`pending`) or still on its way (`sending`).
 * `notice` says what became of a press this page was not waiting for: one of another page, or one repeated here.
 * `onAccepted(requestId)` runs once the press is known to have been bought; it returns true when the page stays.
 */
export function useVideoPress({ account, onAccepted }) {
  const store = useMemo(() => videoPressStore(account), [account]);
  const gateway = useMemo(() => gatewayFor(account, gatewayFetch, getStoredUserId), [account]);
  const [saved, setSaved] = useState({ pending: [], sending: [] });
  const [acting, setActing] = useState(null);
  const [error, setError] = useState(null);
  const [missing, setMissing] = useState(false);
  const [notice, setNotice] = useState(null);
  const alive = useRef(true);
  const running = useRef(null);
  const accepted = useRef(onAccepted);
  useEffect(() => { accepted.current = onAccepted; });
  useEffect(() => {
    let timer; let known = [];
    alive.current = true;
    const refresh = () => {
      const all = store.all();
      const sending = all.filter(store.isSending);
      for (const gone of known.filter((p) => p.quoteId !== running.current && !all.some((x) => x.key === p.key))) {
        const requestId = store.bought(gone.quoteId);
        setNotice({ kind: requestId ? 'bought' : 'notBought', requestId });
        notifyBalanceChanged();
      }
      known = all;
      setSaved({ pending: all.filter((press) => !sending.includes(press)), sending });
      window.clearTimeout(timer);
      if (sending.length) timer = window.setTimeout(refresh, Math.max(1000, Math.min(...sending.map(store.settlesIn)) + 100));
    };
    refresh();
    const stop = onPressChange(refresh);
    window.addEventListener('storage', refresh);
    return () => { alive.current = false; stop(); window.clearTimeout(timer); window.removeEventListener('storage', refresh); };
  }, [store]);

  const run = useCallback(async ({ quoteId, press = null }, work) => {
    if (running.current) return { kind: 'busy' };
    running.current = quoteId;
    setActing({ quoteId, press }); setError(null); setMissing(false); setNotice(null);
    let result;
    try { result = await work(); } finally { running.current = null; }
    if (!['missing', 'busy'].includes(result.kind)) notifyBalanceChanged();
    if (!alive.current) return result;
    // Bought: the button stays shut while the page changes.
    if (result.kind === 'accepted' && accepted.current?.(result.requestId) !== true) return result;
    setActing(null);
    setMissing(result.kind === 'missing');
    if (press && result.kind === 'refused') setNotice({ kind: 'notBought' });
    else if (result.kind === 'gone') setNotice({ kind: 'gone' });
    else setError(result.error ?? null);
    return result;
  }, []);

  return {
    ...saved, acting,
    // Another press is unconfirmed or on its way: buying again could buy the same video twice, and nothing is said of charges.
    held: saved.pending.length + saved.sending.length > 0 && !(acting && !acting.press),
    busy: Boolean(acting), error, missing, notice,
    /** The video bought with this quote, when one was. */
    bought: store.bought,
    clearError: useCallback(() => setError(null), []),
    press: useCallback((quote) => run({ quoteId: quote.quote_id }, () => pressVideo({ quote, store, gateway })), [gateway, run, store]),
    retry: useCallback((press) => run({ quoteId: press.quoteId, press }, () => pressVideo({ saved: press, store, gateway })), [gateway, run, store]),
    check: useCallback((press) => run({ quoteId: press.quoteId, press }, () => resolvePress({ press, store, gateway })), [gateway, run, store]),
  };
}
