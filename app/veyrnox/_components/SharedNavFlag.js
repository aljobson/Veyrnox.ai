'use client';

import { createContext, useContext, useMemo } from 'react';

const SharedNav = createContext({ enabled: false, music: false });

export function SharedNavProvider({ enabled, music, children }) {
  const value = useMemo(() => ({ enabled: enabled === true, music: music === true }), [enabled, music]);
  return <SharedNav.Provider value={value}>{children}</SharedNav.Provider>;
}

// `enabled`: the request-time `sharedNav` runtime key (ADR-0380 phase 7). `music`: whether the Music pages are open.
export function useSharedNav() {
  return useContext(SharedNav);
}
