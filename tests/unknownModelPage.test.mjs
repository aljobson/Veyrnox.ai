import test from 'node:test';
import assert from 'node:assert/strict';
import { isUnknownModelPage, _resetUnknownModelPage } from '../lib/unknownModelPage.js';
import { isUnknownStaticPage } from '../lib/unknownStaticPage.js';

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'k' };
const catalog = ids => async (table, { filter }) => {
  assert.equal(table, 'model_catalog');
  const id = /id=eq\.([^&]+)/.exec(filter)[1];
  return ids.includes(id) ? [{ id }] : [];
};

test('an unknown model address is refused; a known one, its public id and an old id pass', async () => {
  _resetUnknownModelPage();
  const read = catalog(['sana', 'nano-banana-pro-grsai']);
  assert.equal(await isUnknownModelPage('/models/nope', cfg, read), true);
  assert.equal(await isUnknownModelPage('/veyrnox/models/nope/', cfg, read), true);
  assert.equal(await isUnknownModelPage('/models/sana', cfg, read), false);
  assert.equal(await isUnknownModelPage('/models/nano-banana-pro-a2', cfg, read), false);
  assert.equal(await isUnknownModelPage('/models/nano-banana-pro-grsai', cfg, read), false);
});

test('an active tool row without a model page answers a real 404 (UAT B-1)', async () => {
  _resetUnknownModelPage();
  const rows = { 'video-agent': 'video-agent:v1', 'clip-edit': 'clip-edit:v1', 'auto-short-32s': 'auto-short:v1', sana: 'fal-ai/sana' };
  const read = async (table, { columns, filter }) => {
    assert.match(columns, /provider_endpoint/);
    const id = /id=eq\.([^&]+)/.exec(filter)[1];
    return rows[id] ? [{ id, provider_endpoint: rows[id], gated_flag: false }] : [];
  };
  for (const id of ['video-agent', 'clip-edit', 'auto-short-32s']) assert.equal(await isUnknownModelPage(`/models/${id}`, cfg, read), true, id);
  assert.equal(await isUnknownModelPage('/models/sana', cfg, read), false);
});

test('malformed ids need no lookup; other paths, no config and a failed read let the page decide', async () => {
  _resetUnknownModelPage();
  const never = async () => { throw new Error('no read expected'); };
  assert.equal(await isUnknownModelPage('/models/UPPER', cfg, never), true);
  assert.equal(await isUnknownModelPage('/models/%E0%A4%A', cfg, never), true);
  for (const p of ['/models', '/models/sana/extra', '/pricing', undefined]) assert.equal(await isUnknownModelPage(p, cfg, never), false, String(p));
  assert.equal(await isUnknownModelPage('/models/nope', {}, never), false);
  assert.equal(await isUnknownModelPage('/models/nope', cfg, never), false);
});

test('a lookup is remembered for five minutes', async () => {
  _resetUnknownModelPage();
  let reads = 0;
  const read = async () => { reads++; return []; };
  await isUnknownModelPage('/models/nope', cfg, read, 0);
  await isUnknownModelPage('/models/nope', cfg, read, 60_000);
  assert.equal(reads, 1);
  await isUnknownModelPage('/models/nope', cfg, read, 6 * 60_000);
  assert.equal(reads, 2);
});

test('Film Studio answers a real 404 while it is switched off', () => {
  for (const p of ['/app/film-studio', '/app/film-studio/', '/veyrnox/app/film-studio', '/app/film-studio/x']) assert.equal(isUnknownStaticPage(p), true, p);
  assert.equal(isUnknownStaticPage('/app/film-studios'), false);
});
