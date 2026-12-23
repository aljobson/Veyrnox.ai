// Every paperclip that takes a reference offers the person's own Library beside the device: LLM Chat (replies and its media
// composer), the Music Video visual reference, and the owned audio on Create a Song.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as media from '../app/veyrnox/_lib/chatMedia.js';
import * as slots from '../lib/generationSourceSlots.mjs';
import * as settings from '../app/veyrnox/_lib/generationSettings.js';
import * as batch from '../app/veyrnox/_lib/imageBatch.js';
import * as free from '../app/veyrnox/_lib/freeAllowance.js';
import * as attach from '../lib/createAttach.mjs';

const jsx = createRequire(import.meta.url)('react/jsx-runtime');
const flush = () => new Promise(resolve => setImmediate(resolve));
const t = id => id;
const text = { id: 'text', name: 'Text', kind: 'image', credits: 1, media: {} };
const edit = { id: 'edit', name: 'Edit', kind: 'image', credits: 3, media: { image: { required: true, maxFiles: 2 } } };
const libraryImage = { id: '11111111-1111-4111-8111-111111111111', url: 'https://r2.test/a.png', label: 'A lake', mimeType: 'image/png' };

function chatMedia(models) {
  const h = hookHarness({ browser: { setTimeout: fn => { queueMicrotask(fn); return 1; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {} } });
  const sent = [];
  const { useChatMediaGeneration } = h.load('app/veyrnox/_components/chat/useChatMediaGeneration.js', {
    '../../../../lib/generationSourceSlots.mjs': slots, '../../../../lib/createAttach.mjs': attach,
    '../../_lib/uploadConvert.mjs': { needsConversion: () => false, prepareUploads: async files => ({ files, failed: [] }) },
    '../../_lib/chatMedia': media, '../../_lib/generationSettings': settings, '../../_lib/imageBatch': batch, '../../_lib/freeAllowance': free,
    '../../_lib/useFreeAllowance': { useFreeAllowance: () => ({}) }, '../../_lib/jobHistory': { pushJobHistory() {} },
    '../../_lib/useStudioJobs': { useStudioJobs: () => ({ jobs: [], generating: false, startJobs() {}, addJob() {}, clearJobs() {} }) },
    '../../_lib/gateway': { GatewayError: class extends Error {}, makeIdempotencyKey: () => 'key', notifyBalanceChanged() {},
      gatewayFetch: async (path, options) => {
        if (path === '/balance') return { balance: 100 };
        sent.push(JSON.parse(options.body));
        return { job_id: 'job', balance_after: 90 };
      } },
  });
  const props = { kind: 'image', models, catalogLive: true, reloadCatalog() {} };
  return { h, sent, render: () => h.render(useChatMediaGeneration, props) };
}

test('a Library image attached in chat picks a model that takes it and is sent by its job id, not uploaded', async () => {
  const { h, sent, render } = chatMedia([text, edit]);
  render(); await flush();
  await render().attachFiles([{ asset: libraryImage }]);
  let state = render();
  assert.equal(state.model.id, 'edit');
  assert.equal(state.attachNotice.switched, 'Edit');
  assert.deepEqual(slots.sourceList(state.sources.image).map(source => source.assetId), [libraryImage.id]);
  state.setConsent(true); await flush(); state = render();
  assert.equal(await state.generate('A lake at dawn'), true);
  assert.equal(sent.length, 1, 'no upload request');
  assert.deepEqual(sent[0].references ?? sent[0].inputs?.references, [{ slot: 'image', origin: 'asset', asset_id: libraryImage.id }]);
  h.dispose();
});

test('the chat paperclip offers what the open models of the composer take together', () => {
  const lip = { id: 'lip', kind: 'video', media: { image: { required: true }, audio: { required: true } } };
  assert.deepEqual(attach.attachCapacityAcross([text, edit, lip]), { image: 2, video: 0, audio: 1 });
  assert.deepEqual(attach.attachCapacityAcross([text]), { image: 0, video: 0, audio: 0 }, 'nothing to attach to');
  assert.deepEqual(attach.attachCapacityAcross([]), { image: 0, video: 0, audio: 0 });
  assert.deepEqual(attach.attachCapacityAcross(undefined), { image: 0, video: 0, audio: 0 });
});

/** One component with its hooks run once; `state` replaces a starting value. */
function component(path, state = value => value) {
  const react = { useState: value => [state(value), () => {}], useRef: current => ({ current }), useEffect() {}, useCallback: fn => fn };
  const stub = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : name === 'useI18n' ? () => ({ t, locale: 'en' }) : name === 'pluralKey' ? (_t, _l, key) => key : name)});
  const { code } = transformSync(readFileSync(path, 'utf8'), { loader: 'jsx', jsx: 'automatic', format: 'cjs' });
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => id === 'react' ? react : id === 'react/jsx-runtime' ? jsx : stub, loaded, loaded.exports);
  return loaded.exports;
}
const label = node => nodes(node).length ? JSON.stringify(node.props.children) : '';

test('the reply paperclip opens a menu with this device and the Library', () => {
  const { AttachButton } = component('app/veyrnox/_components/chat/AttachBar.js', value => (value === false ? true : value));
  let opened = 0;
  const tree = AttachButton({ onPick() {}, onLibrary() { opened += 1; }, disabled: false, full: false });
  const choices = nodes(tree).filter(node => node.props?.['data-attach-from']);
  assert.deepEqual(choices.map(node => node.props['data-attach-from']), ['device', 'library']);
  assert.match(label(choices[1]), /app\.create\.sources\.library/);
  choices[1].props.onClick();
  assert.equal(opened, 1);
  const full = AttachButton({ onPick() {}, onLibrary() {}, disabled: false, full: true });
  assert.equal(nodes(full).filter(node => node.props?.['data-attach-from']).length, 0, 'no menu when no more images fit');
});

test('a prompt attachment offers the Library only where the page can take one, and says where the file is', () => {
  const { PromptAssetPicker } = component('app/veyrnox/_components/PromptAssetPicker.jsx');
  let opened = 0;
  const base = { accept: 'image/png', onChoose() {}, onRemove() {} };
  const withLibrary = PromptAssetPicker({ ...base, onLibrary() { opened += 1; }, assets: [{ id: 'a', kind: 'image', label: 'A', fromLibrary: true }] });
  const button = nodes(withLibrary).find(node => node.type === 'button' && /sources\.library/.test(label(node)));
  button.props.onClick();
  assert.equal(opened, 1);
  assert.match(JSON.stringify(withLibrary), /libraryReady/);
  assert.doesNotMatch(JSON.stringify(withLibrary), /promptAssets\.local"/);
  assert.doesNotMatch(JSON.stringify(PromptAssetPicker(base)), /app\.create\.sources\.library/);
});

test('Music Video wires the visual reference to the Library', () => {
  const page = readFileSync('app/veyrnox/_components/music/video/VideoNew.jsx', 'utf8');
  assert.match(page, /onLibrary=\{\(\) => setPickingVisual\(true\)\}/);
  assert.match(page, /<LibraryPicker kind="image" onPick=\{chooseLibraryVisual\}/);
});

test('Create a Song reads a Library sound as the file it would have been picked as', async context => {
  const panel = component('app/veyrnox/_components/music/MusicSourceUploadPanel.jsx');
  const { librarySourceFile } = panel;
  let reply = () => new Response('sound');
  const fetched = [];
  context.mock.method(globalThis, 'fetch', async (url, options) => { fetched.push({ url, options }); return reply(); });
  const item = { label: 'Neon\u0007 Rain', mimeType: 'audio/wav', url: 'https://r2.test/song' };
  const file = await librarySourceFile(item);
  assert.deepEqual([file.name, file.type, await file.text()], ['Neon  Rain.wav', 'audio/wav', 'sound']);
  assert.deepEqual(fetched, [{ url: item.url, options: { credentials: 'omit', signal: undefined } }]);
  assert.equal((await librarySourceFile({ ...item, label: '', mimeType: 'audio/mpeg' })).name, 'library-audio.mp3');
  reply = () => new Response('', { status: 403 });
  await assert.rejects(librarySourceFile(item), /library_audio_unavailable/);

  const { MusicSourceUploadPanel } = component('app/veyrnox/_components/music/MusicSourceUploadPanel.jsx', value => (value === false ? true : value));
  const tree = MusicSourceUploadPanel({ enabled: true, selectedId: '', onSelectionChange() {} });
  assert.ok(nodes(tree).some(node => node.props?.['data-testid'] === 'music-source-library'));
  assert.ok(nodes(tree).some(node => node.type === 'LibraryPicker' && node.props.kind === 'audio'));
});

function songPanel(context, download, startTimer = setTimeout) {
  const h = hookHarness({ browser: { setTimeout: startTimer, clearTimeout, clearInterval() {}, requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame() {} } });
  const { MusicSourceUploadPanel } = h.load('app/veyrnox/_components/music/MusicSourceUploadPanel.jsx', {
    '../../_lib/gateway': { gatewayFetch() {} }, '../../_lib/performanceStudio': {}, '../../../../lib/musicSources': { MUSIC_SOURCE_MAX_BYTES: 1000 },
    '../Icon': { Icon: 'Icon' }, '../LibraryPicker': { LibraryPicker: 'LibraryPicker' }, '../../../../components/I18nProvider': { useI18n: () => ({ t }) },
  });
  const keys = [];
  const request = async (_path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : {};
    if (body.action === 'reserve') { keys.push(body.idempotency_key); return { id: 'r', upload_url: 'https://r2.test/put' }; }
    if (body.action === 'complete') throw new Error('inspection failed');
    return { sources: [] };
  };
  const props = { enabled: true, selectedId: '', onSelectionChange() {}, request, put: async () => ({ ok: true }) };
  context.mock.method(globalThis, 'fetch', download);
  const render = () => h.render(MusicSourceUploadPanel, props);
  const find = check => nodes(render()).find(check);
  const button = key => find(node => node.type === 'button' && label(node).includes(key));
  render(); button('attachAudio').props.onClick();
  const pick = item => { find(node => node.props?.['data-testid'] === 'music-source-library').props.onClick(); return find(node => node.type === 'LibraryPicker').props.onPick(item); };
  return { h, keys, find, button, pick };
}
const song = { label: 'Song', mimeType: 'audio/wav', url: 'https://r2.test/song' };

test('a second Library sound with the same name and size never resumes the upload of the first', async context => {
  const { h, keys, find, button, pick } = songPanel(context, async () => new Response('sound'));
  for (const url of ['https://r2.test/a', 'https://r2.test/b']) {
    await pick({ ...song, url });
    find(node => node.props?.type === 'checkbox').props.onChange({ target: { checked: true } });
    await button('upload.start').props.onClick();
  }
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  h.dispose();
});

test('a Library sound that is still downloading says so and can be cancelled', async context => {
  const { h, find, button, pick } = songPanel(context, (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
  const picking = pick(song);
  assert.ok(find(node => node.props?.role === 'status' && label(node).includes('loading')));
  button('upload.cancel').props.onClick();
  await picking;
  assert.equal(find(node => node.props?.role === 'alert'), undefined);
  assert.equal(find(node => node.props?.['data-testid'] === 'music-source-library').props.disabled, false);
  h.dispose();
});

test('a Library sound that fails to download, or takes too long, says which', async context => {
  const failed = songPanel(context, async () => new Response('', { status: 403 }));
  await failed.pick(song);
  assert.match(label(failed.find(node => node.props?.role === 'alert')), /upload\.libraryFailed/);
  failed.h.dispose();

  context.mock.restoreAll();
  let expire;
  const slow = songPanel(context, (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))), fn => { expire = fn; return 1; });
  const picking = slow.pick(song);
  expire();
  await picking;
  assert.match(label(slow.find(node => node.props?.role === 'alert')), /upload\.libraryTimeout/);
  slow.h.dispose();
});

test('a Library sound over the size limit stops downloading even when the server sends no size', async context => {
  let sent = 0, cancelled = false;
  const body = new ReadableStream({ pull(stream) { sent += 1; stream.enqueue(new Uint8Array(400)); }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
  const { h, find, pick } = songPanel(context, async () => new Response(body));
  await pick(song);
  assert.match(label(find(node => node.props?.role === 'alert')), /upload\.fileSize/);
  assert.deepEqual([sent, cancelled], [3, true], 'stopped at the first chunk past the 1000-byte limit');
  h.dispose();
});
