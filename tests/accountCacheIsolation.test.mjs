import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptSession, clearSession, getSession, getFreshAccessToken, getStoredUserId } from '../app/lib/authClient.js';
import { jobHistoryLabels } from '../app/veyrnox/_lib/templatePromptVisibility.js';
import { hydrateFromHistory } from '../app/veyrnox/_lib/libraryRows.js';
import { readJobHistory, pushJobHistory } from '../app/veyrnox/_lib/jobHistory.js';
import { NEW_CHAT, readDraft, writeDraft, readStars, toggleStar, readNotice, writeNotice } from '../app/veyrnox/_lib/chatLocal.js';

const store = new Map();
globalThis.localStorage = {
  getItem: k => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
  key: i => [...store.keys()][i],
  get length() { return store.size; },
};
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://auth.test';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test';
const session = (id, expires_in = 3600) => ({ user: { id }, access_token: id, refresh_token: `refresh-${id}`, expires_in });
const job = { job_id: 'private-job', prompt: 'private prompt' };

test('invalidation removes cached prompts and the legacy unscoped history', () => {
  adoptSession(session('alice'));
  pushJobHistory(job);
  store.set('veyrnox_job_history_v1', JSON.stringify([job]));
  assert.equal(readJobHistory()[0].prompt, job.prompt);
  clearSession();
  assert.deepEqual(readJobHistory(), []);
  assert.equal([...store.keys()].some(k => k.startsWith('veyrnox_job_history')), false);
});

test('switching account cannot read prior prompts, even if old scoped data remains', () => {
  adoptSession(session('alice'));
  pushJobHistory(job);
  adoptSession(session('bob'));
  store.set('veyrnox_job_history_v2:alice', JSON.stringify([job]));
  assert.deepEqual(readJobHistory(), []);
  pushJobHistory({ job_id: 'bob-job' });
  assert.deepEqual(readJobHistory().map(j => j.job_id), ['bob-job']);
  clearSession();
});

test('ending the session removes unsent chat text, starred replies and a chat\'s waiting notice', () => {
  adoptSession(session('alice'));
  assert.equal(getStoredUserId(), 'alice');
  writeDraft(localStorage, getStoredUserId(), NEW_CHAT, 'private draft');
  toggleStar(localStorage, getStoredUserId(), 'thread-1', 'm1');
  writeNotice(localStorage, getStoredUserId(), 'thread-1', 'stop_unsure');
  assert.deepEqual(readNotice(localStorage, getStoredUserId(), 'thread-1'), { code: 'stop_unsure' });
  store.set('veyrnox_chat_draft_v1:new', 'left by the unscoped version');
  clearSession();
  assert.equal(getStoredUserId(), null);
  assert.equal([...store.keys()].some(k => k.startsWith('veyrnox_chat_')), false);
});

test('a different user signing in finds no chat text from the last one', () => {
  adoptSession(session('alice'));
  writeDraft(localStorage, getStoredUserId(), NEW_CHAT, 'private draft');
  toggleStar(localStorage, getStoredUserId(), 'thread-1', 'm1');
  writeNotice(localStorage, getStoredUserId(), NEW_CHAT, 'insufficient_balance', { credits: 3 });
  adoptSession(session('bob'));
  assert.equal(readDraft(localStorage, getStoredUserId(), NEW_CHAT), '');
  assert.deepEqual(readStars(localStorage, getStoredUserId(), 'thread-1'), []);
  assert.equal(readNotice(localStorage, getStoredUserId(), NEW_CHAT), null);
  assert.equal([...store.keys()].some(k => k.startsWith('veyrnox_chat_')), false);
  clearSession();
});

test('refreshing the same user\'s session keeps their draft and the notice beside it', () => {
  adoptSession(session('alice'));
  writeDraft(localStorage, getStoredUserId(), NEW_CHAT, 'still typing');
  writeNotice(localStorage, getStoredUserId(), NEW_CHAT, 'stop_unsure');
  adoptSession(session('alice'));
  assert.equal(readDraft(localStorage, getStoredUserId(), NEW_CHAT), 'still typing');
  assert.deepEqual(readNotice(localStorage, getStoredUserId(), NEW_CHAT), { code: 'stop_unsure' }, 'an hourly token refresh must not take the warning away from the text');
  clearSession();
});

test('the draft belongs to the stored user even while the access token waits on a refresh', () => {
  adoptSession(session('alice', -600));
  assert.equal(getSession(), null);
  assert.equal(getStoredUserId(), 'alice');
  clearSession();
});

test('anonymous history writes are discarded', () => {
  clearSession();
  pushJobHistory(job);
  assert.deepEqual(readJobHistory(), []);
});

test('refresh rejection after an account switch cannot invalidate the new account', async () => {
  adoptSession(session('alice', 10));
  let release;
  globalThis.fetch = () => new Promise(resolve => { release = resolve; });
  const pending = getFreshAccessToken();
  await new Promise(resolve => setImmediate(resolve));
  adoptSession(session('bob'));
  pushJobHistory({ job_id: 'bob-job' });
  release(Response.json({ error: 'invalid_grant' }, { status: 400 }));
  assert.equal(await pending, null);
  assert.equal(getSession().user.id, 'bob');
  assert.equal(readJobHistory()[0].job_id, 'bob-job');
  clearSession();
});

test('late gateway responses cannot populate the next account history', async () => {
  const { register } = await import('node:module');
  register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) {
    return next(s.endsWith('/authClient') ? s + '.js' : s, c);
  }`));
  const { gatewayFetch } = await import('../app/veyrnox/_lib/gateway.js');
  adoptSession(session('alice'));
  let release;
  globalThis.fetch = () => new Promise(resolve => { release = resolve; });
  const pending = gatewayFetch('/jobs');
  await new Promise(resolve => setImmediate(resolve));
  adoptSession(session('bob'));
  release(Response.json({ jobs: [job] }));
  await assert.rejects(pending, { code: 'account_changed' });
  assert.deepEqual(readJobHistory(), []);
  clearSession();
});

test('the new label version survives history storage and later writes', () => {
  adoptSession(session('label-owner'));
  pushJobHistory({ job_id: 'new-label', ...jobHistoryLabels(null, 'p'.repeat(60)) });
  pushJobHistory({ job_id: 'another-job' });
  const saved = readJobHistory().find(entry => entry.job_id === 'new-label');
  assert.equal(saved.labels, 2);
  assert.equal(hydrateFromHistory(saved).prompt, 'p'.repeat(60));
  assert.equal(saved.name.length, 40);
  clearSession();
});
