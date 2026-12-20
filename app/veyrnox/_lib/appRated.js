import { getStoredUserId, gotrueAuthed } from '../../lib/authClient.js';

// "Already rated" belongs to the account, so it follows the person to every browser. A click on the store link is all the
// web can know: the store never tells us whether a rating was left.
const RATED = 'app_store_rated';
const clicked = new Set();

/** True when the ask must stay away. An account that cannot be read counts as rated, so a fault never nags. */
export async function accountRated(owner, request = gotrueAuthed) {
  if (!owner || clicked.has(owner)) return true;
  try {
    const user = await request('/auth/v1/user', { method: 'GET' });
    return user?.id !== owner || user.user_metadata?.[RATED] === true;
  } catch { return true; }
}

/** Saves the click. This page stops asking at once; a save that fails twice is tried again at the next click. */
export async function markAccountRated(owner, request = gotrueAuthed, current = getStoredUserId) {
  if (!owner) return false;
  clicked.add(owner);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (current() !== owner) return false;
    try { await request('/auth/v1/user', { method: 'PUT', body: { data: { [RATED]: true } } }); return true; } catch { /* one more try */ }
  }
  return false;
}
