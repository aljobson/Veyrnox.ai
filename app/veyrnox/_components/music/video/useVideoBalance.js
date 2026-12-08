'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';

export function useVideoBalance(account) {
  const [state, setState] = useState(null);
  const sequence = useRef(0);
  const liveAccount = useRef(null);
  const captureBalance = useCallback(() => ({ account, sequence: sequence.current }), [account]);
  const seedBalance = useCallback((balance, token) => {
    if (liveAccount.current === account && token.account === account && token.sequence === sequence.current && typeof balance === 'number') {
      sequence.current += 1;
      setState({ account, balance });
    }
  }, [account]);
  useEffect(() => {
    liveAccount.current = account;
    sequence.current += 1;
    setState(null);
    if (!account) return undefined;
    const refresh = async () => {
      const request = ++sequence.current;
      try {
        const result = await gatewayFetch('/balance', { signal: AbortSignal.timeout(15000) });
        if (request === sequence.current && liveAccount.current === account) { sequence.current += 1; setState({ account, balance: result.balance }); }
      } catch {
        if (request === sequence.current && liveAccount.current === account) { sequence.current += 1; setState(null); }
      }
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    refresh();
    window.addEventListener('veyrnox:balance-changed', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => {
      sequence.current += 1; liveAccount.current = null;
      window.removeEventListener('veyrnox:balance-changed', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [account]);
  return { balance: state?.account === account ? state.balance : null, captureBalance, seedBalance };
}
