'use client';
import { useEffect, useState } from 'react';
import { getFreshAccessToken, getStoredSession, getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { fetchSwapOffer } from './templateSwapOwnOffer.mjs';
export function useTemplateSwapAvailable(id) {
  const [state, setState] = useState({ id: null, offer: null, loading: true });
  useEffect(() => {
    let controller;
    async function check() {
      controller?.abort(); controller = new AbortController();
      const signal = controller.signal;
      const offer = await fetchSwapOffer(id, { token: () => (getStoredSession() ? getFreshAccessToken() : null), signal });
      if (!signal.aborted) setState({ id, offer, loading: false });
    }
    const refresh = event => { if (event.detail?.id === id) void check(); };
    let account = getStoredUserId();
    // The price can depend on the account, so a sign-in or sign-out on the page reads it again; a token refresh does not.
    const stop = onSessionChange(() => { const next = getStoredUserId(); if (next !== account) { account = next; void check(); } });
    check(); window.addEventListener('focus', check);
    window.addEventListener('veyrnox:template-swap-refresh', refresh);
    return () => { stop(); controller?.abort(); window.removeEventListener('focus', check); window.removeEventListener('veyrnox:template-swap-refresh', refresh); };
  }, [id]);
  return state.id === id ? state : { id, offer: null, loading: Boolean(id) };
}
