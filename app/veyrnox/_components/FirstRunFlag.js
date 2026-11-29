'use client';

import { createContext, useContext } from 'react';

const FirstRunFlag = createContext(false);

export function FirstRunFlagProvider({ enabled, children }) {
  return <FirstRunFlag.Provider value={enabled === true}>{children}</FirstRunFlag.Provider>;
}

// True when the request-time `firstRun` runtime key is on (ADR-0380).
export function useFirstRunEnabled() {
  return useContext(FirstRunFlag);
}
