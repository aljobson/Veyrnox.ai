'use client';

import { getStoredUserId, getStoredSession } from '../../../lib/authClient';
import { validMusicReceipt, definitiveMusicRejection, canRetryMusicConfirmation, savePendingConfirmation, loadPendingConfirmation } from './musicConfirmation';
import { useMusicCelebrations } from '../../_lib/useMusicCelebrations';
import { createQuoteGate } from '../../../../lib/quoteRevisionGate.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';

const TERMINAL_STATES = new Set(['succeeded', 'partial', 'failed', 'refunded']);
const STALE_TERMS = new Set(['quote_stale', 'contract_stale', 'draft_stale']);
const settleRender = () => new Promise((resolve) => setTimeout(resolve, 0));

function normalizedCode(error) {
  return String(error?.code || error?.message || 'unknown').toLowerCase();
}

export function musicServerError(error) {
  const code = normalizedCode(error);
  const copy = {
    no_token: 'Sign in to load your Music balance and models.',
    unauthenticated: 'Your session ended. Sign in again to continue.',
    account_changed: 'Your account changed. Reload Music before confirming a quote.',
    music_unavailable: 'Server generation is paused.',
    prompt_not_allowed: 'That direction cannot be used. Try a different musical description.',
    prompt_invalid: 'The song brief has a character that cannot be used. Remove it and review the price again.',
    title_invalid: 'The title has a character that cannot be used. Remove it and review the price again.',
    insufficient_balance: 'You do not have enough spendable credits for both versions.',
    quote_expired: 'That quote expired. Review a new quote before creating.',
    quote_stale: 'The model price changed. Review the refreshed quote before creating.',
    contract_stale: 'contract_stale',
    draft_stale: 'draft_stale',
    quote_already_used: 'That quote was already used. Review a new quote to create again.',
    pair_acceptance_unknown: 'We could not confirm the result. Retry safely with the same request key.',
    receipt_unknown: 'We could not verify the result. Retry safely with the same request key.',
    network_error: 'The network is unavailable. Try again.',
    storage_unavailable: 'This browser could not keep a safe retry record, so nothing was charged. Allow site storage and try again.',
    rate_limited: 'Music is receiving too many requests. Wait a moment and try again.',
    concurrency_limit: 'Four shared Music requests are already active. Let one finish before confirming another.',
  };
  return copy[code] || 'Music is temporarily unavailable.';
}

/** `order` is the page's kept order (useMusicOrder). Without one, this hook keeps an unanswered confirmation for its own tab. */
export function useMusicServerState({ active = true, order = null } = {}) {
  const [entitlements, setEntitlements] = useState(null);
  const [quote, setQuote] = useState(null);
  const [generations, setGenerations] = useState([]);
  const registerCelebration = useMusicCelebrations(generations);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const confirmKey = useRef(null);
  const pendingRef = useRef(null);
  const [pendingConfirmation, setPendingConfirmation] = useState(null);
  const [reconciled, setReconciled] = useState(0);
  const updatePending = useCallback((value) => {
    pendingRef.current = value;
    setPendingConfirmation(value);
    return savePendingConfirmation(globalThis.sessionStorage, value);
  }, []);
  const keepsOwnPending = !order;
  // After a reload, an unresolved confirmation comes back with its quote and key so the retry is the same request.
  useEffect(() => {
    if (!keepsOwnPending || pendingRef.current) return;
    const saved = loadPendingConfirmation(globalThis.sessionStorage);
    if (!saved) return;
    pendingRef.current = saved;
    confirmKey.current = { quoteId: saved.quoteId, key: saved.key };
    setPendingConfirmation(saved);
    setQuote(saved.quote);
  }, [keepsOwnPending]);
  const confirming = useRef(false);
  const lastQuoteRequest = useRef(null);
  // A quote response that arrives after the input changed is discarded instead
  // of restoring a quote for text the person no longer has.
  const [gate] = useState(createQuoteGate);
  const generationReads = useRef(new Map());

  const readGeneration = useCallback(async (id) => {
    const sequence = (generationReads.current.get(id) || 0) + 1;
    generationReads.current.set(id, sequence);
    const next = await gatewayFetch(`/music/generations/${id}`, { promptOnAuth: false });
    return { id, next, sequence };
  }, []);

  const applyGeneration = useCallback(({ id, next, sequence }) => {
    if (generationReads.current.get(id) !== sequence) return false;
    setGenerations((current) => current.map((item) => item.id === id
      ? { ...item, ...next, title: next.title || item.title }
      : item));
    return true;
  }, []);

  const refreshGeneration = useCallback(async (id) => {
    // A confirmed mutation owns these refreshes even if a routine poll later
    // supersedes its generation read or that read hits a transient failure.
    notifyBalanceChanged();
    void gatewayFetch('/music/entitlements', { promptOnAuth: false })
      .then((next) => setEntitlements(next))
      .catch(() => {});
    const generation = await readGeneration(id);
    if (!applyGeneration(generation)) return null;
    return generation.next;
  }, [applyGeneration, readGeneration]);

  // A price or an order that reads these again stays in progress, so its form stays locked.
  const loadEntitlements = useCallback(async () => {
    setBusy((now) => now || 'loading');
    setError('');
    setErrorCode('');
    try {
      const next = await gatewayFetch('/music/entitlements');
      setEntitlements(next);
      return next;
    } catch (reason) {
      setErrorCode(reason?.code || 'unknown');
      setError(musicServerError(reason));
      return null;
    } finally {
      setBusy((now) => (now === 'loading' ? '' : now));
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setTimeout(loadEntitlements, 0);
    return () => window.clearTimeout(timer);
  }, [active, loadEntitlements]);

  const clearQuote = useCallback(() => {
    if (pendingRef.current) return;
    gate.invalidate();
    setQuote(null);
    confirmKey.current = null;
    lastQuoteRequest.current = null;
  }, [gate]);

  const abandonConfirmation = useCallback(() => {
    if (confirming.current) return;
    updatePending(null);
    clearQuote();
  }, [clearQuote, updatePending]);

  const quoteRevisionNow = useCallback(() => gate.current(), [gate]);
  const clearGenerations = useCallback(() => setGenerations([]), []);

  // `startedAt` is the revision captured before slow preparation (for example a
  // draft save); if anything invalidated the quote meanwhile, do not request one.
  const reviewQuote = useCallback(async (request, startedAt, onContractStale) => {
    if (pendingRef.current) return null;
    if (startedAt !== undefined && !gate.unchanged(startedAt)) return null;
    let mine = gate.start();
    setBusy('quoting');
    setError('');
    setErrorCode('');
    setQuote(null);
    confirmKey.current = null;
    try {
      const next = await gatewayFetch('/music/generation-quotes', {
        method: 'POST',
        body: JSON.stringify(request),
      });
      if (!gate.isCurrent(mine)) return null;
      setQuote(next);
      lastQuoteRequest.current = { request, refresh: onContractStale };
      return next;
    } catch (reason) {
      if (gate.isCurrent(mine)) {
        const code = normalizedCode(reason);
        if (STALE_TERMS.has(code)) {
          const fresh = await loadEntitlements();
          const replacement = await onContractStale?.(fresh);
          if (replacement?.mode) {
            // Draft refresh changes controlled fields whose effects invalidate
            // the old quote revision. Retry only after those effects settle.
            await settleRender();
            mine = gate.start();
            try {
              const next = await gatewayFetch('/music/generation-quotes', {
                method: 'POST', body: JSON.stringify(replacement),
              });
              if (!gate.isCurrent(mine)) return null;
              setQuote(next);
              lastQuoteRequest.current = { request: replacement, refresh: onContractStale };
              return next;
            } catch (retryError) {
              setErrorCode(normalizedCode(retryError));
              setError(musicServerError(retryError));
              return null;
            }
          }
        }
        setErrorCode(code);
        setError(musicServerError(reason));
      }
      return null;
    } finally {
      if (gate.isLatestStart(mine)) setBusy('');
    }
  }, [gate, loadEntitlements]);

  const showAccepted = useCallback((result, title = '') => {
    registerCelebration(result, quote?.total_credits);
    const accepted = {
      id: result.generation_id,
      state: 'queued', // A repeated order may have finished already. The first read brings its song.
      candidates: result.candidates || [],
      title,
      model_id: quote?.model_id,
      created_at: new Date().toISOString(),
    };
    setGenerations((current) => [accepted, ...current.filter((item) => item.id !== accepted.id)]);
    setEntitlements((current) => current ? { ...current, balance: Number(result.balance_after) } : current);
    setQuote(null);
    confirmKey.current = null;
    lastQuoteRequest.current = null;
    notifyBalanceChanged();
    void gatewayFetch('/music/entitlements', { promptOnAuth: false })
      .then((next) => setEntitlements(next))
      .catch(() => {});
  }, [quote, registerCelebration]);

  // Takes a refused price off. Terms that changed get a new price at once.
  const replaceQuote = useCallback(async (code, onContractStale) => {
    const previous = lastQuoteRequest.current;
    setQuote(null);
    confirmKey.current = null;
    if (!STALE_TERMS.has(code)) return;
    const fresh = await loadEntitlements();
    const replacement = await (onContractStale || previous?.refresh)?.(fresh);
    if (!replacement?.mode) return;
    await settleRender();
    await reviewQuote(replacement, undefined, previous?.refresh);
  }, [loadEntitlements, reviewQuote]);

  async function sendOrder({ title, text, onContractStale } = {}) {
    if (confirming.current) return null;
    confirming.current = true;
    setBusy('confirming');
    setError('');
    setErrorCode('');
    try {
      const result = await order.send(quote, text);
      if (result) showAccepted(result, title);
      return result;
    } catch (reason) {
      const code = normalizedCode(reason);
      await replaceQuote(code, onContractStale);
      setErrorCode(code);
      setError(musicServerError(reason));
      return null;
    } finally {
      confirming.current = false;
      setBusy('');
    }
  }

  const confirmQuote = useCallback(async (context = {}) => {
    if (!quote?.quote_id || confirming.current || !getStoredUserId()) return null;
    if (pendingRef.current && !canRetryMusicConfirmation(pendingRef.current, getStoredUserId())) return null;
    confirming.current = true;
    setBusy('confirming');
    setError('');
    setErrorCode('');
    if (confirmKey.current?.quoteId !== quote.quote_id) {
      confirmKey.current = { quoteId: quote.quote_id, key: makeIdempotencyKey() };
    }
    // The key must survive a reload before any credits can move; without that, send nothing.
    if (!pendingRef.current
      && !updatePending({ quoteId: quote.quote_id, key: confirmKey.current.key, credits: quote.total_credits, quote, userId: getStoredUserId(), userEmail: getStoredSession?.()?.user?.email || null })) {
      updatePending(null);
      confirming.current = false;
      setBusy('');
      setErrorCode('storage_unavailable');
      setError(musicServerError({ code: 'storage_unavailable' }));
      return null;
    }
    try {
      const result = await gatewayFetch('/music/generations', {
        method: 'POST',
        body: JSON.stringify({
          quote_id: quote.quote_id,
          idempotency_key: confirmKey.current.key,
          provider_contract: quote.provider_contract,
        }),
      });
      if (!validMusicReceipt(result)) throw Object.assign(new Error('Invalid generation receipt'), { code: 'receipt_unknown' });
      updatePending(null);
      showAccepted(result, context.title);
      return result;
    } catch (reason) {
      const code = normalizedCode(reason);
      if (definitiveMusicRejection(reason)) updatePending(null);
      if (reason?.code === 'quote_already_used' && !(Number(reason?.status) >= 500)) {
        await loadEntitlements();
        updatePending(null);
        setReconciled((value) => value + 1);
      }
      if (definitiveMusicRejection(reason) || (code === 'quote_already_used' && !pendingRef.current)) {
        await replaceQuote(code, context.onContractStale);
      }
      setErrorCode(code);
      setError(musicServerError(reason));
      return null;
    } finally {
      confirming.current = false;
      setBusy('');
    }
  }, [loadEntitlements, quote, replaceQuote, showAccepted, updatePending]);

  const activeGenerationKey = generations
    .filter((item) => item?.id && !TERMINAL_STATES.has(item.state))
    .map((item) => item.id)
    .sort()
    .join('|');

  useEffect(() => {
    if (!activeGenerationKey) return undefined;
    let stopped = false;
    let timer;
    const poll = async () => {
      const ids = activeGenerationKey.split('|');
      const reads = await Promise.all(ids.map(async (id) => {
        try {
          return await readGeneration(id);
        } catch (reason) {
          return { id, reason };
        }
      }));
      if (stopped) return;
      const finished = reads.some((item) => item.next && TERMINAL_STATES.has(item.next.state));
      reads.filter((item) => item.next).forEach(applyGeneration);
      if (finished) notifyBalanceChanged();
      if (reads.some((item) => item.reason || !TERMINAL_STATES.has(item.next?.state))) {
        timer = window.setTimeout(poll, 1800);
      }
    };
    timer = window.setTimeout(poll, 800);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [activeGenerationKey, applyGeneration, readGeneration]);

  return {
    entitlements, quote, generations, busy, error, errorCode, quoteRevisionNow, pendingConfirmation, abandonConfirmation, reconciled,
    clearQuote, clearGenerations, reviewQuote, confirmQuote: order ? sendOrder : confirmQuote, refreshGeneration, reload: loadEntitlements,
  };
}
