// First-run paywall note (ADR-0380, paid-only creation). After sign-up the person is held at the paywall while their
// typed words wait in the handover. This says so, in words, and quotes what a first generation costs from the live
// catalog. The price is never computed here and never guessed: no live catalog answer means no price is quoted.

/**
 * @param {{ enabled: boolean, handover: { modelId: string } | null | undefined, models: Array<{ id: string, name?: string, credits?: unknown }>, live: boolean }} input
 * @returns {{ kind: 'none' } | { kind: 'saved' } | { kind: 'savedPrice', model: string, credits: number }}
 */
export function firstRunPaywallNote({ enabled, handover, models, live }) {
  if (!enabled || !handover) return { kind: 'none' };
  const model = live ? models.find((item) => item.id === handover.modelId) : undefined;
  const credits = model?.credits;
  if (!model || typeof credits !== 'number' || !Number.isSafeInteger(credits) || credits <= 0) return { kind: 'saved' };
  return { kind: 'savedPrice', model: model.name || model.id, credits };
}

// The two strings, so every locale file and test names the same keys.
export const FIRST_RUN_PAYWALL_KEYS = ['app.hardPaywall.firstRun.saved', 'app.hardPaywall.firstRun.savedPrice'];
