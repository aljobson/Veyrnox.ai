'use client';

import { Fragment, useEffect, useState, useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';

const accountId = () => getStoredUserId() || 'signed-out';
const serverAccount = () => 'signed-out';

// Remount account pages and pollers when identity changes, including another
// tab signing out. Their old effects clean up and private React state is lost.
// The remount happens in the render that sees the new identity, so no child
// renders once with the old account's state.
// Hydration always moves from the server's 'signed-out' to the stored id once:
// that is the same person, so it does not remount. Keying on it did, and a
// page still streaming in was drawn twice (/presets: 3,170 nodes in page QA).
export function AccountBoundary({ children }) {
  const account = useSyncExternalStore(onSessionChange, accountId, serverAccount);
  // The identity the children were mounted for; null until hydration is over.
  const [mountedAs, setMountedAs] = useState(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (mountedAs === null) setMountedAs(accountId());
  }, [mountedAs]);
  if (mountedAs !== null && account !== mountedAs) {
    setMountedAs(account);
    setGeneration(generation + 1);
  }
  return <Fragment key={generation}>{children}</Fragment>;
}
