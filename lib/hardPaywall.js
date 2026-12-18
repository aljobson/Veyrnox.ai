// Hard paywall toggle retired (2026-12-18): web stays open for browsing with a closable
// onboarding paywall on first visit and an always-on paid-action check at Create.
// Compatibility export retained returning false so browsing is never hard-locked by env flags.
export function hardPaywallEnabled() {
  return false;
}
