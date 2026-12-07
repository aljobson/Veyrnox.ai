'use client';
// The help launcher lives in the page header (HelpLauncher.js), the helper itself in the layout
// (MascotAssistant.jsx). This module joins the two: the helper says whether it is mounted and open,
// the header button asks it to toggle. A floating launcher used to sit over page content instead.

const TOGGLE_EVENT = 'veyrnox:help-toggle';
// useSyncExternalStore needs the same snapshot object back on every read, or hydration fails.
const CLOSED = Object.freeze({ available: false, open: false });
let state = CLOSED;
const listeners = new Set();

export const HELP_LAUNCHER_SELECTOR = '[data-help-launcher]';

export function subscribeHelpLauncher(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const helpLauncherState = () => state;
export const helpLauncherServerState = () => CLOSED;

export function publishHelpState(next) {
  if (next.available === state.available && next.open === state.open) return;
  state = { available: next.available, open: next.open };
  listeners.forEach((listener) => listener());
}

export function requestHelpToggle() {
  window.dispatchEvent(new CustomEvent(TOGGLE_EVENT));
}

export function onHelpToggleRequest(handler) {
  window.addEventListener(TOGGLE_EVENT, handler);
  return () => window.removeEventListener(TOGGLE_EVENT, handler);
}

// Focus the header button that is on screen (the marketing and studio headers each carry one).
export function focusHelpLauncher() {
  const buttons = [...document.querySelectorAll(HELP_LAUNCHER_SELECTOR)];
  buttons.find((button) => button.getClientRects().length > 0)?.focus();
}
