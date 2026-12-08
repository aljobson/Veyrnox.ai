/** Only a complete receipt proves that the server accepted the request. */
export function validMusicReceipt(value) {
  return Boolean(value && typeof value === 'object' && typeof value.generation_id === 'string'
    && value.generation_id.trim() && typeof value.balance_after === 'number' && Number.isFinite(value.balance_after));
}

export function definitiveMusicRejection(error) {
  if (Number(error?.status) >= 500) return false;
  const code = error?.code;
  if (['account_changed', 'network_error', 'pair_acceptance_unknown', 'gateway_error', 'receipt_unknown'].includes(code)) return false;
  return ['quote_expired', 'quote_stale', 'contract_stale', 'draft_stale', 'insufficient_credits', 'insufficient_balance', 'concurrency_limit'].includes(code)
    || (error?.status >= 400 && error.status < 500 && (typeof error?.body?.error === 'string' || error?.body?.error?.code === code)
      && /(?:^invalid_|_invalid$|_required$|_not_allowed$|^validation_error$|^body_too_large$)/.test(code));
}

export function canRetryMusicConfirmation(pending, userId) {
  return Boolean(userId && pending?.userId === userId);
}

// A confirmation whose result is unknown must survive a page reload: the retry
// has to reuse the same quote and idempotency key, or a second song is charged.
export const MUSIC_PENDING_KEY = 'veyrnox.music.pendingConfirmation';

/** Returns false when the record could not be kept, so no paid request may be sent. */
export function savePendingConfirmation(storage, pending) {
  try {
    if (!storage) return false;
    if (pending) {
      storage.setItem(MUSIC_PENDING_KEY, JSON.stringify(pending));
      return storage.getItem(MUSIC_PENDING_KEY) !== null;
    }
    storage.removeItem(MUSIC_PENDING_KEY);
    return true;
  } catch { return false; }
}

export function loadPendingConfirmation(storage) {
  try {
    const value = JSON.parse(storage?.getItem(MUSIC_PENDING_KEY) || 'null');
    const valid = value && typeof value.key === 'string' && typeof value.userId === 'string'
      && value.quote && typeof value.quote.quote_id === 'string' && value.quote.quote_id === value.quoteId;
    return valid ? value : null;
  } catch { return null; }
}
