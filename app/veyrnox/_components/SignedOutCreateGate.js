'use client';

import { Suspense, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { usesSignedOutCreate } from '../_lib/signedOutCreate.mjs';
import { useFirstRunEnabled } from './FirstRunFlag';
import { SignedOutCreate } from './SignedOutCreate';

// AccountBoundary remounts this subtree on sign-out; only a boolean survives it.
let hadAccount = false;
const account = () => {
  const user = getStoredUserId() || '';
  if (user) hadAccount = true;
  return user;
};
const unknown = () => null; // The server cannot know who is signed in.
const Placeholder = () => <div aria-busy="true" className="min-h-dvh" />;

function Choose({ children }) {
  const user = useSyncExternalStore(onSessionChange, account, unknown);
  const query = useSearchParams();
  if (user === null) return <Placeholder />;
  if (!usesSignedOutCreate({ enabled: true, account: user, hadAccount, search: query.toString() })) return children;
  return <SignedOutCreate wanted={internalModelId(query.get('model')) || ''}>{children}</SignedOutCreate>;
}

// ADR-0380: with the switch off this is the studio exactly as before.
export function SignedOutCreateGate({ children }) {
  return useFirstRunEnabled() ? <Suspense fallback={<Placeholder />}><Choose>{children}</Choose></Suspense> : children;
}
