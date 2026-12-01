'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { firstResultState } from '../../../lib/firstResult.js';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { useFirstRunSince } from '../_components/FirstRunSince';
import { gatewayFetch } from './gateway';

// ADR-0380 decision 5. The daily check-in, the pack prompt and the page tours wait here until the account has a result.
// The answer is read again on each page change, never when a job finishes, so a prompt cannot cover the result itself.
export const RETRY_MS = [2000, 8000, 30000];
export const READ_MS = 10_000;
const openKey = (owner) => `veyrnox_prompts_open_${owner}`;
const opened = new Set();
const listeners = new Set();
let last = { owner: null, path: null };
let timer = null;

// Once open, always open: a creation the person deletes later does not bring the wait back.
function isOpen(owner) {
  if (opened.has(owner)) return true;
  try { return localStorage.getItem(openKey(owner)) === '1'; } catch { return false; }
}
function open(owner) {
  opened.add(owner);
  try { localStorage.setItem(openKey(owner), '1'); } catch { /* read again next time */ }
  listeners.forEach((fn) => fn());
}

// A read that stalls counts as failed. The signal also keeps it out of the gateway's shared plain GETs, so the next
// attempt is a new request.
async function account() {
  const stop = new AbortController();
  let deadline;
  const late = new Promise((_, reject) => { deadline = setTimeout(() => { stop.abort(); reject(new Error('timeout')); }, READ_MS); });
  try { return await Promise.race([gatewayFetch('/account', { signal: stop.signal }), late]); } finally { clearTimeout(deadline); }
}

async function read(turn, since, attempt) {
  let state = 'unknown';
  try { state = firstResultState(await account(), since); } catch { /* unknown: asked again below */ }
  // Another account, a sign-out or another tab's sign-in: this answer belongs to nobody on screen.
  if (getStoredUserId() !== turn.owner) return;
  if (state === 'older') { open(turn.owner); return; }
  if (last !== turn) return;
  // Only the first read of a page may release a new account: a retry can find the result this page is showing.
  if (state === 'made' && attempt === 0) { open(turn.owner); return; }
  if (state !== 'unknown' || attempt >= RETRY_MS.length) return;
  timer = setTimeout(() => { if (last === turn && getStoredUserId() === turn.owner) void read(turn, since, attempt + 1); }, RETRY_MS[attempt]);
}

// Several prompts ask on one page: they share one read.
export function checkFirstResult(owner, path, since) {
  if (!owner || isOpen(owner) || (last.owner === owner && last.path === path)) return;
  clearTimeout(timer);
  last = { owner, path };
  void read(last, since, 0);
}

function subscribe(fn) {
  listeners.add(fn);
  const off = onSessionChange(() => { if (!getStoredUserId()) last = { owner: null, path: null }; fn(); });
  return () => { listeners.delete(fn); off(); };
}
const ownerNow = () => getStoredUserId() || '';
const noOwner = () => '';
const holdsNow = () => { const owner = getStoredUserId(); return !owner || !isOpen(owner); };
const holdsOnServer = () => true;

/** True while the optional prompts must stay away. Always false, with no read, when the wait is switched off. */
export function useOptionalPromptsHeld() {
  const since = useFirstRunSince();
  const pathname = usePathname();
  const owner = useSyncExternalStore(subscribe, ownerNow, noOwner);
  const holds = useSyncExternalStore(subscribe, holdsNow, holdsOnServer);
  useEffect(() => { if (since && owner && holds) checkFirstResult(owner, pathname, since); }, [since, owner, holds, pathname]);
  return since !== null && holds;
}
