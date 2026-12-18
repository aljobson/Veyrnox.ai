// Only an explicit press can invoke either callback. Never retain a send for later.
// Flag-independent: Create always checks access and shows the paywall when access is missing.
export function runPaidPress({ state, balance, price, planRequired, insufficient }, show, send) {
  if (planRequired) return show('plans');
  if (!Number.isFinite(price) || price < 0) return show('unknown');
  if (price === 0) return send();
  if (state === 'checking' || state === 'unknown') return show('unknown');
  if (state === 'locked' && !(balance > 0)) return show('plans');
  if (!Number.isFinite(balance)) return show('unknown');
  if (insufficient || balance < price) return show('credits');
  return send();
}
