import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { visibleText } from './helpers/visibleText.mjs';

const FILE = 'app/veyrnox/_components/AddFilesDialog.js';
function render(locale, messages, capacity) {
  const f = fixture(locale, '/app/create', { messages, signedIn: true });
  return f.render(React.createElement(f.load(FILE).AddFilesDialog, { capacity, onAdd() {}, onClose() {} }));
}

test('Add files shows upload, both tabs and a counter for each kind the model takes', async () => {
  const text = visibleText(render('en', await appMessagesFor('en'), { image: 2, video: 1, audio: 0 }));
  for (const part of ['Add files', 'Upload files or drag them here', '+ Upload file', 'Generated', 'Uploaded', 'All', 'Images0/2', 'Videos0/1', 'Cancel', 'Add']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('Audios'), 'a kind the model cannot take has no filter');
});

test('Add files renders translated copy with no raw keys', async () => {
  for (const locale of ['de', 'ja', 'ar']) {
    const html = render(locale, await appMessagesFor(locale), { image: 3, video: 3, audio: 3 });
    assert.doesNotMatch(html, /app\.create\.addFiles\./, locale);
  }
});

test('Create opens Add files from its button and from a template, keeping the open model (a template model stays)', () => {
  const page = readCreateSource();
  assert.match(page, /data-testid="create-add-files"[^>]*onClick=\{\(\) => setAddFilesOpen\(true\)\}/);
  assert.match(page, /onChooseSource=\{\(\) => setAddFilesOpen\(true\)\}/);
  assert.match(page, /<AddFilesDialog capacity=\{attachCapacity\(model, models\)\} onAdd=\{attachFiles\}/);
  assert.match(page, /const pool = attachPool\(currentModels, currentModel\);/);
});

import { loadDevicePreviews } from '../app/veyrnox/_lib/devicePreviews.mjs';
const flush = () => new Promise(resolve => setImmediate(resolve));
test('saved image and video blobs get previews, audio keeps its icon, and cleanup revokes every URL', async () => {
  const loads = [], created = [], revoked = [], values = [];
  const rows = ['image', 'video', 'audio'].map(kind => ({ id: kind, kind }));
  const cache = loadDevicePreviews(async id => { loads.push(id); return { blob: id }; }, value => values.push(value), {
    createObjectURL: blob => { created.push(blob); return `blob:${blob}`; }, revokeObjectURL: url => revoked.push(url),
  });
  cache.update(rows);
  await flush();
  assert.deepEqual(loads, ['image', 'video']);
  assert.deepEqual(created, ['image', 'video']);
  assert.deepEqual(values.at(-1), { 'd-image': 'blob:image', 'd-video': 'blob:video' });
  cache.dispose(); assert.deepEqual(revoked, ['blob:image', 'blob:video']);
});
test('a file read finishing after close creates no object URL; unreadable files retain fallback icons', async () => {
  let resolve;
  const cache = loadDevicePreviews(
    id => id === 'bad' ? Promise.reject(Error('missing')) : new Promise(done => { resolve = done; }),
    () => assert.fail('no stale updates'), { createObjectURL: () => assert.fail('no leaked URLs'), revokeObjectURL() {} });
  cache.update([{ id: 'late', kind: 'video' }, { id: 'bad', kind: 'image' }]);
  await flush(); cache.dispose(); resolve({ blob: 'late' }); await flush();
});
test('uploaded previews use images or muted metadata-only video without autoplay', () => {
  const source = readFileSync(FILE, 'utf8');
  assert.match(source, /loadDevicePreviews\(id => loadDeviceLibrary\(actor, id\), setSavedPreviews\)/);
  assert.match(source, /item.kind === 'image' && <img src=\{item.previewUrl\}/);
  assert.match(source, /item.kind === 'video' && <video src=\{item.previewUrl\} muted playsInline preload="metadata"/);
  assert.doesNotMatch(source, /autoPlay/);
});

test('adding and removing rows reuses previews and pending reads by identity', async () => {
  const loads = [], revoked = [], values = [];
  const pending = new Map();
  const cache = loadDevicePreviews(id => {
    loads.push(id);
    return new Promise(resolve => pending.set(id, resolve));
  }, value => values.push(value), {
    createObjectURL: blob => `blob:${blob}`, revokeObjectURL: url => revoked.push(url),
  });
  const row = id => ({ id, kind: 'image' });
  cache.update([row('first')]); await flush();
  pending.get('first')({ blob: 'first' }); await flush();
  cache.update([row('first'), row('second')]); await flush();
  assert.deepEqual(values.at(-1), { 'd-first': 'blob:first' });
  assert.deepEqual(revoked, []);
  cache.update([row('first'), row('second')]); await flush();
  assert.deepEqual(loads, ['first', 'second'], 'pending reads are reused too');
  pending.get('second')({ blob: 'second' }); await flush();
  assert.deepEqual(values.at(-1), { 'd-first': 'blob:first', 'd-second': 'blob:second' });
  cache.update([row('second')]);
  assert.deepEqual(revoked, ['blob:first']);
  assert.deepEqual(values.at(-1), { 'd-second': 'blob:second' });
  cache.dispose();
  assert.deepEqual(revoked, ['blob:first', 'blob:second']);
});

test('removing then readding a pending row cannot publish its earlier read', async () => {
  const pending = [], created = [], values = [];
  const cache = loadDevicePreviews(() => new Promise(resolve => pending.push(resolve)), value => values.push(value), {
    createObjectURL: blob => { created.push(blob); return `blob:${blob}`; }, revokeObjectURL() {},
  });
  const rows = [{ id: 'same', kind: 'video' }];
  cache.update(rows); await flush();
  cache.update([]); cache.update(rows); await flush();
  pending[0]({ blob: 'stale' }); await flush();
  assert.deepEqual(created, []);
  pending[1]({ blob: 'current' }); await flush();
  assert.deepEqual(values.at(-1), { 'd-same': 'blob:current' });
  cache.dispose();
});
