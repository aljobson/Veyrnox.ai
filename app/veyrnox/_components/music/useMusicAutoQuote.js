'use client';
import { useEffect, useRef, useState } from 'react';
import { autoQuoteDecision, pressDecision, stableMusicRequest } from './musicAutoQuote';
import { useMusicCreateSession } from './MusicCreateSession';

export function useMusicAutoQuote({ request, ready, custom, review, context }) {
  const session = useMusicCreateSession();
  const { quote, busy, pendingConfirmation, accountMatches, signedIn, entitlements, reviewQuote, confirmQuote, quoteRevisionNow, reconciled } = session;
  const requestKey = stableMusicRequest(request);
  const pressing = useRef(false);
  const [notice, setNotice] = useState(null);
  const [expiry, setExpiry] = useState(null);
  const [history, setHistory] = useState({ requestKey, reconciled, attemptedKey: null, usedKey: null });
  const nextHistory = {
    requestKey, reconciled,
    attemptedKey: history.requestKey === requestKey ? history.attemptedKey : null,
    usedKey: history.reconciled !== reconciled ? requestKey : history.requestKey === requestKey ? history.usedKey : null,
  };
  if (history.requestKey !== requestKey || history.reconciled !== reconciled) setHistory(nextHistory);
  const alreadyUsed = nextHistory.usedKey === requestKey;
  const attemptedKey = nextHistory.attemptedKey;
  const latest = useRef(null);
  useEffect(() => { latest.current = { request, context }; }, [request, context]);
  const saved = !custom || custom.status === 'saved';
  useEffect(() => {
    if (autoQuoteDecision({ ready, busy, pendingConfirmation, alreadyUsed, signedIn, available: entitlements?.available,
      saved, dirty: custom?.dirty, requestKey, attemptedKey, quote }) !== 'quote') return undefined;
    const revision = quoteRevisionNow();
    const timer = window.setTimeout(() => {
      setHistory(current => ({ ...current, attemptedKey: requestKey }));
      void reviewQuote(latest.current.request, revision, latest.current.context?.onContractStale);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [requestKey, ready, busy, pendingConfirmation, alreadyUsed, signedIn, entitlements?.available, custom?.status, custom?.dirty, quote, reviewQuote, quoteRevisionNow, saved, attemptedKey]);
  useEffect(() => {
    if (!quote) return undefined;
    const timer = window.setTimeout(() => setExpiry(quote.quote_id), Math.max(0, Date.parse(quote.expires_at) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [quote]);
  const expired = Boolean(quote && expiry === quote.quote_id);
  async function press() {
    if (pressing.current) return;
    const decision = pressDecision({ busy, pendingConfirmation, accountMatches, quote, ready: ready && signedIn && entitlements?.available && !alreadyUsed });
    if (decision === 'wait') return;
    pressing.current = true;
    try {
      if (decision === 'confirm') {
        const created = await confirmQuote(context);
        // The quote is spent: mark this exact request used, so the button reads it as created, not as a failed price check (UAT 2026-12-21 C-5).
        if (created) setHistory(current => ({ ...current, usedKey: requestKey }));
        return created;
      }
      setHistory(current => ({ ...current, attemptedKey: requestKey }));
      const next = await review();
      if (next) setNotice({ quoteId: next.quote_id, text: 'priceUpdated' });
      return next;
    } finally { pressing.current = false; }
  }
  return { press, attempted: attemptedKey === requestKey, expired, alreadyUsed, notice: notice && notice.quoteId === quote?.quote_id ? notice.text : '' };
}
