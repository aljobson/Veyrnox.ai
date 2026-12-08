import { getSession } from '../../lib/authClient.js';

const PREFIX = 'veyrnox_generation_replays_v1:';
const MAX_ENTRIES = 20;
const MAX_BYTES = 64 * 1024;

const ownerKey = () => {
  const owner = getSession()?.user?.id;
  return typeof owner === 'string' && owner ? `${PREFIX}${owner}` : null;
};

function readAll(storage = globalThis.localStorage) {
  const key = ownerKey();
  if (!key || !storage) return [];
  try {
    const value = JSON.parse(storage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter(item => item && typeof item.job_id === 'string') : [];
  } catch { return []; }
}

export function readGenerationReplay(jobId, storage = globalThis.localStorage) {
  return readAll(storage).find(item => item.job_id === jobId) ?? null;
}

export function writeGenerationReplay(entry, storage = globalThis.localStorage) {
  const key = ownerKey();
  if (!key || !storage || !entry?.job_id || !entry?.model_id || (!entry.prompt && !entry.preset)) return false;
  const clean = { job_id: entry.job_id, model_id: entry.model_id,
    ...(typeof entry.prompt === 'string' && entry.prompt ? { prompt: entry.prompt.slice(0, 10000) } : {}),
    ...(typeof entry.preset === 'string' && entry.preset ? { preset: entry.preset.slice(0, 200) } : {}), at: Date.now() };
  let rows = [clean, ...readAll(storage).filter(item => item.job_id !== clean.job_id)].slice(0, MAX_ENTRIES);
  while (rows.length && new TextEncoder().encode(JSON.stringify(rows)).length > MAX_BYTES) rows.pop();
  try { storage.setItem(key, JSON.stringify(rows)); return true; }
  catch {
    if (rows.length <= 1) return false;
    try { storage.setItem(key, JSON.stringify(rows.slice(0, -1))); return true; } catch { return false; }
  }
}

export function clearGenerationReplays(storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    for (let i = storage.length - 1; i >= 0; i--) {
      const key = storage.key(i);
      if (key?.startsWith(PREFIX)) storage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('veyrnox:history-cleared', () => clearGenerationReplays());

