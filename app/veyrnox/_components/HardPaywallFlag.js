'use client';

import { createContext, useContext } from 'react';

const HardPaywallFlag = createContext(false);

export function HardPaywallFlagProvider({ enabled, children }) {
  return <HardPaywallFlag.Provider value={enabled === true}>{children}</HardPaywallFlag.Provider>;
}

// True when the request-time server flag is on (ADR-0314).
export function useHardPaywallEnabled() {
  return useContext(HardPaywallFlag);
}

export const PaidAction = createContext(null);

export function usePaidPress() {
  const guard = useContext(PaidAction);
  return (options, send) => event => {
    event?.preventDefault();
    if (guard) return guard(options, () => send(event));
  };
}
