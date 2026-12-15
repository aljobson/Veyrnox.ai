import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';

// One tab, one signed-in session, one navigation. Keep the private payload out of
// the generic landing slot. A reload loses the ticket and requires a fresh Open.
let owner = null, ticket = null, pending = null, unsubscribe;
function observe() {
  const id = getStoredUserId();
  if (!id || id !== owner) {
    pending = null;
    owner = id;
    ticket = id ? {} : null;
  }
  return ticket;
}

export function videoSession() {
  if (!unsubscribe && typeof window !== 'undefined' && window.addEventListener) unsubscribe = onSessionChange(session => {
    if (!session) { owner = null; ticket = null; pending = null; }
    else observe();
  });
  return observe();
}

export function keepVideo(session, key, payload) {
  if (!session || session !== videoSession()) return false;
  pending = { key, payload };
  return true;
}

export function claimVideo(key) {
  const session = videoSession();
  if (!session || !key || pending?.key !== key) return null;
  const value = pending.payload;
  pending = null;
  return { value, current: () => session === videoSession() };
}
