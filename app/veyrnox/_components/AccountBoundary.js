'use client';

import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';

const accountId = () => getStoredUserId() || 'signed-out';
const serverAccount = () => 'signed-out';

// Remount account pages and pollers when identity changes, including another
// tab signing out. Their old effects clean up and private React state is lost.
// Hydration always moves from the server's 'signed-out' to the stored id once:
// that is the same person, so it does not remount. Keying on it did, and the
// whole page sat in the DOM twice while the new tree loaded (/presets: 3,170
// nodes on signed-in phones).
export function AccountBoundary({ children }) {
  const account = useSyncExternalStore(onSessionChange, accountId, serverAccount);
  const mountedAs = useRef(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (mountedAs.current === null) {
      mountedAs.current = accountId();
    } else if (account !== mountedAs.current) {
      mountedAs.current = account;
      setGeneration((n) => n + 1);
    }
  }, [account]);
  return <Fragment key={generation}>{children}</Fragment>;
}
