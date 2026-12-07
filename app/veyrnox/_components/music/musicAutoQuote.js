export function stableMusicRequest(value) {
  if (Array.isArray(value)) return `[${value.map(stableMusicRequest).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${stableMusicRequest(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function autoQuoteDecision({ ready, busy, pendingConfirmation, alreadyUsed, signedIn, available, saved = true, dirty = false, requestKey, attemptedKey, quote }) {
  return ready && !busy && !pendingConfirmation && !alreadyUsed && signedIn && available && saved && !dirty
    && requestKey && requestKey !== attemptedKey && !quote ? 'quote' : 'wait';
}

export function pressDecision({ busy, pendingConfirmation, accountMatches = true, quote, now = Date.now(), ready }) {
  if (busy) return 'wait';
  if (pendingConfirmation) return accountMatches ? 'confirm' : 'wait';
  if (!ready) return 'wait';
  if (!quote || Date.parse(quote.expires_at) <= now || !Number.isFinite(Date.parse(quote.expires_at))) return 'quote';
  return quote.affordable ? 'confirm' : 'wait';
}
