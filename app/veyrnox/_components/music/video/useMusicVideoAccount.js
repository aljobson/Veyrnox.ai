'use client';

import { useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../../../lib/authClient';

const never = () => () => {};
/** undefined until the page has read the session, null when signed out, otherwise the account id. */
export function useMusicVideoAccount() {
  const account = useSyncExternalStore(onSessionChange, getStoredUserId, () => null);
  const mounted = useSyncExternalStore(never, () => true, () => false);
  return mounted ? account || null : undefined;
}
