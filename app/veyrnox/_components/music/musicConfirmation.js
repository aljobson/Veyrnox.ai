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
