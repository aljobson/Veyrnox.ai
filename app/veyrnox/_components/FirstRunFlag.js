'use client';

import { createContext, useContext, useMemo } from 'react';

const FirstRunFlag = createContext(false);

export function FirstRunFlagProvider({ enabled, children }) {
  return <FirstRunFlag.Provider value={enabled === true}>{children}</FirstRunFlag.Provider>;
}

// True when the request-time `firstRun` runtime key is on (ADR-0380).
export function useFirstRunEnabled() {
  return useContext(FirstRunFlag);
}

// The shared menu's flag (phase 7) is its own switch. It lives in this file because a client file the root layout names is
// written into every route's manifest, and the Worker has a size budget (scripts/check-worker-size.mjs).
const SharedNav = createContext({ enabled: false, music: false });

export function SharedNavProvider({ enabled, music, children }) {
  const value = useMemo(() => ({ enabled: enabled === true, music: music === true }), [enabled, music]);
  return <SharedNav.Provider value={value}>{children}</SharedNav.Provider>;
}

// `enabled`: the request-time `sharedNav` runtime key (ADR-0380 phase 7). `music`: whether the Music pages are open.
export function useSharedNav() {
  return useContext(SharedNav);
}
