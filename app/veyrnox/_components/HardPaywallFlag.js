'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { gatewayFetch } from '../_lib/gateway';

export function useOfferBalance(active) {
  const [balance, setBalance] = useState(null);
  useEffect(() => {
    if (!active) return;
    let revision = 0;
    function refresh() {
      const current = ++revision;
      gatewayFetch('/balance', { promptOnAuth: false }).then(
        data => { if (current === revision) setBalance(data.balance); },
        () => { if (current === revision) setBalance(null); },
      );
    }
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('veyrnox:balance-changed', refresh);
    return () => {
      revision++;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('veyrnox:balance-changed', refresh);
    };
  }, [active]);
  return balance;
}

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
