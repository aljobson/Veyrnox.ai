'use client';

import { createContext, useContext } from 'react';

const FirstRunSince = createContext(null);

export function FirstRunSinceProvider({ since, children }) {
  return <FirstRunSince.Provider value={since}>{children}</FirstRunSince.Provider>;
}

// The date new accounts count from (ADR-0380, phase 6), or null when no account waits for its first result.
export function useFirstRunSince() {
  return useContext(FirstRunSince);
}
