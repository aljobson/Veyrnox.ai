// Only an explicit press can invoke either callback. Never retain a send for later.
export function runPaidPress({ enabled, state, balance, price, planRequired, insufficient }, show, send) {
  if (planRequired) return show(enabled ? 'plans' : 'planRequired');
  if (!Number.isFinite(price) || price < 0) return show('unknown');
  if (price === 0) return send();
  if (enabled && (state === 'checking' || state === 'unknown')) return show('unknown');
  if (enabled && state === 'locked' && !(balance > 0)) return show('plans');
  if (!Number.isFinite(balance)) return show('unknown');
  if (insufficient || balance < price) return show('credits');
  return send();
}
