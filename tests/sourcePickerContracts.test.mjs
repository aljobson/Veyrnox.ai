import { readCreateSource } from './helpers/createSource.mjs';
import { englishAppImports } from './helpers/appI18nStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as slots from '../lib/generationSourceSlots.mjs';
import * as inputTypes from '../lib/uploadInputTypes.mjs';
import * as convert from '../app/veyrnox/_lib/uploadConvert.mjs';
import * as pickedCheck from '../lib/pickedFileCheck.mjs';
import * as audioRules from '../app/veyrnox/_lib/audioBarRules.mjs';
import { mediaGenerationSources } from '../app/veyrnox/_lib/chatMedia.js';

const require = createRequire(import.meta.url);
const read = path => (path === 'app/veyrnox/app/create/page.js' ? readCreateSource() : readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const module = { exports: {} };
const compile = path => ts.transpileModule(read(path), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText;
const compiled = compile('app/veyrnox/_components/SourcePickers.js');
const load = (path, imports = {}) => {
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', compile(path))(id => imports[id] || require(id), loaded, loaded.exports);
  return loaded.exports;
};
const audioBar = load('app/veyrnox/_components/AudioBar.jsx', { '../_lib/audioFocus': { claimAudioFocus() {}, releaseAudioFocus() {} }, '../_lib/audioBarRules.mjs': audioRules });
const preview = { exports: load('app/veyrnox/_components/SourcePreview.js', { './AudioBar': audioBar }) };
const resolveImport = id => id === './SourcePreview' ? preview.exports : id === './Icon' ? { Icon: ({ name }) => require('react').createElement('svg', { 'data-icon': name }) } : id.endsWith('/generationSourceSlots.mjs') ? slots : id.endsWith('/uploadInputTypes.mjs') ? inputTypes : id.endsWith('/uploadConvert.mjs') ? convert : id.endsWith('/pickedFileCheck.mjs') ? pickedCheck : englishAppImports[id.replace('../../../', '../../../../')] || require(id);
new Function('require', 'module', 'exports', compiled)(resolveImport, module, module.exports);
const render = (media, sources = {}) => renderToStaticMarkup(createElement(module.exports.SourcePickers, {
  media, sources, onPick() {}, onLibrary() {},
}));

test('all declared source slots expose typed uploads and Library, including optional end frames', () => {
  const html = render({ image: { required: true }, endImage: { required: false }, video: { required: true }, audio: { required: true }, private: {} });
  assert.match(html, /End image · optional/);
  assert.equal((html.match(/>From library<\/button>/g) || []).length, 4);
  assert.equal((html.match(/type="file"/g) || []).length, 4, 'unknown slots remain unavailable');
  for (const kind of ['image', 'video', 'audio']) assert.ok(html.includes(`accept="${inputTypes.pickerAccept(kind)}"`), kind);
  assert.match(render({ endImage: {} }, { endImage: { assetId: 'fixture', previewUrl: 'https://fixture.test/end.png', label: 'End' } }), /alt="End image"/);
});

test('an attached video or sound is a player with its name, never a tick', () => {
  const clip = { assetId: 'clip', previewUrl: 'https://fixture.test/clip.mp4', label: 'Clip' };
  const song = { assetId: 'song', previewUrl: 'https://fixture.test/song.mp3', label: 'Song' };
  for (const html of [render({ video: {}, audio: {} }, { video: clip, audio: song }), render({ video: { maxFiles: 2 }, audio: { maxFiles: 2 } }, { video: [clip], audio: [song] })]) {
    assert.match(html, /<video src="https:\/\/fixture\.test\/clip\.mp4#t=0\.001" controls=""[^>]*aria-label="Clip"/);
    assert.match(html, /role="group" aria-label="Song"[^>]*><div[^>]*data-vx-audio=""><audio src="https:\/\/fixture\.test\/song\.mp3"[^>]*><\/audio><div data-vx-audio-bar="inline"/);
    assert.match(html, /aria-label="Play"/);
    assert.doesNotMatch(html, /data-icon="check"/);
  }
});

test('a file address is written as a browser writes it, and a signed address is untouched', () => {
  const show = (kind, url) => renderToStaticMarkup(createElement(preview.exports.SourcePreview, { kind, url, label: 'File' }));
  const signed = 'https://fixture.test/a%2Fb.mp4?sig=x%2By%3D';
  for (const kind of ['image', 'video', 'audio']) {
    for (const url of ['blob:https://fixture.test/1', signed, '/oddlings/a.webp']) assert.ok(show(kind, url).includes(`src="${url}`), `${kind} ${url}`);
    assert.ok(show(kind, 'https://fixture.test/a?b="<c>').includes('src="https://fixture.test/a?b=%22%3Cc%3E'), kind);
  }
  assert.equal(new URL('https://fixture.test/a?b="<c>').href, 'https://fixture.test/a?b=%22%3Cc%3E');
});

test('source hints are MIME facts, not assumptions about speech or faces', () => {
  const html = render({ audio: { required: true, maxSeconds: 120, label: 'Mixed audio' }, video: { required: true, maxSeconds: 40 } });
  assert.match(html, /Mixed audio · required/);
  assert.match(html, /MP3 or WAV, up to 20 MB, up to 120s/);
  assert.doesNotMatch(html, /speech|visible face/i);
});

test('reference video hints show duration and per-side bounds while existing slots keep their copy', () => {
  const html = render({ video: { required: true, minSeconds: 3, maxSeconds: 10, minSide: 720, maxSide: 2160 } });
  assert.match(html, /MP4 only, up to 100 MB, 3–10 s, 720–2160 pixels on each side/);
  assert.doesNotMatch(html, /up to 10s|MOV|WebM/);
  assert.match(html, /accept="video\/mp4"/);
  assert.match(render({ video: { maxSeconds: 40 } }), /MP4, MOV or WebM, up to 100 MB, up to 40s/);
  assert.match(render({ image: { maxPixels: 6000000 } }), /up to 6 MP/);
  assert.match(render({ video: { minSeconds: 3, minSide: 720 } }), /at least 3 s, at least 720 pixels on each side/);
  assert.match(render({ video: { maxSide: 2160 } }), /up to 2160 pixels on each side/);
  for (const picked of [{ file: { name: 'clip.mp4' } }, { label: 'clip.mp4', needsUpload: true }]) {
    const selected = render({ video: { minSeconds: 3, maxSeconds: 10, minSide: 720, maxSide: 2160 } }, { video: picked });
    assert.match(selected, /MP4 only, up to 100 MB, 3–10 s, 720–2160 pixels on each side/);
    assert.doesNotMatch(selected, /MOV|WebM/);
    for (const match of selected.matchAll(/accept="([^"]+)"/g)) assert.equal(match[1], 'video/mp4');
  }
});

test('Studio and Chat route every Library slot through the shared kind and MIME facts', () => {
  for (const path of ['app/veyrnox/app/create/page.js', 'app/veyrnox/_components/chat/MediaComposer.js']) {
    const source = (path === 'app/veyrnox/app/create/page.js' ? readCreateSource() : read(path));
    assert.match(source, /<LibraryPicker\s+kind=\{generationSlotKind\(libraryFor\)\}\s+mimeTypes=\{generationMimeTypes\(generationSlotKind\(libraryFor\)\)\}/, path);
  }
});

test('Studio preserves mixed upload and Library slot roles with consent and batch idempotency', async () => {
  const model = { media: { image: {}, endImage: {}, video: {}, audio: {} } };
  const calls = [];
  const refs = await mediaGenerationSources(model, {
    image: { file: { name: 'start.png' } }, endImage: { assetId: 'end-asset' },
    video: { assetId: 'video-asset' }, audio: { file: { name: 'mix.wav' } },
    undeclared: { assetId: 'ignored' },
  }, async file => { calls.push(file.name); return `owned/${file.name}`; });
  assert.deepEqual(refs, {
    references: [{slot:'image',origin:'upload',key:'owned/start.png'}, {slot:'endImage',origin:'asset',asset_id:'end-asset'}, {slot:'video',origin:'asset',asset_id:'video-asset'}, {slot:'audio',origin:'upload',key:'owned/mix.wav'}],
    source_keys: [{ key: 'owned/start.png', slot: 'image' }, { key: 'owned/mix.wav', slot: 'audio' }],
    source_assets: [{ asset_id: 'end-asset', slot: 'endImage' }, { asset_id: 'video-asset', slot: 'video' }],
  });
  assert.deepEqual(calls, ['start.png', 'mix.wav']);
  await assert.rejects(mediaGenerationSources(model, { image: { file: { name: 'start.png' } }, undeclared: { assetId: 'must-not-be-dropped' } }, () => assert.fail('unsupported source must stop before uploading'), { strict: true }), error => error.code === 'source_type_unsupported');
  const page = readCreateSource();
  const submit = page.slice(page.indexOf('async function onSubmit()'), page.indexOf('function cancel()'));
  assert.match(submit, /run\.sources \?\?= await mediaGenerationSources\(model, sources, uploadSource, \{ strict: strictOwnerProofSources \}\);/);
  assert.match(submit, /const \{ references, source_keys, source_assets \} = run\.sources;/);
  assert.match(submit, /if \(missingConsent\)/);
  assert.match(submit, /consent: anySource \? true : undefined/);
  assert.match(submit, /idempotency_key: keys\[i\]/);
  assert.ok(submit.indexOf('mediaGenerationSources(') < submit.indexOf('await sendInOrder('));
});

test('three references render separately with per-file removal and an over-cap notice', () => {
  const files = [{assetId:'one',label:'one'},{assetId:'two',label:'two'},{assetId:'three',label:'three'}];
  const html = render({image:{maxFiles:3}}, {image:files});
  for (const label of ['one','two','three']) assert.ok(html.includes(label));
  assert.equal((html.match(/data-icon="close"/g)||[]).length,3);
  assert.equal((html.match(/type="file"/g)||[]).length,0);
  assert.match(render({image:{maxFiles:1}},{image:files}),/role="alert"/);
});

test('a multi-file slot shows its count, and names files @Image1, @Image2 only when the prompt uses them', () => {
  const media = { image: { required: true, maxFiles: 3 } };
  const sources = { image: [{ assetId: 'fixture', previewUrl: 'https://fixture.test/a.png', label: 'a' }, { assetId: 'fixture', previewUrl: 'https://fixture.test/b.png', label: 'b' }] };
  const plain = renderToStaticMarkup(createElement(module.exports.SourcePickers, { media, sources, onPick() {} }));
  const named = renderToStaticMarkup(createElement(module.exports.SourcePickers, { media, sources, onPick() {}, tokens: true }));
  assert.doesNotMatch(plain, /@Image1/);
  assert.match(named, /@Image1/);
  assert.match(named, /@Image2/);
});

test('a single start picture is named @Image1 when the prompt uses it, and the end frame is not', () => {
  const media = { image: { required: true }, endImage: { required: false } };
  const sources = { image: { assetId: 'fixture', previewUrl: 'https://fixture.test/a.png', label: 'a' }, endImage: { assetId: 'fixture', previewUrl: 'https://fixture.test/b.png', label: 'b' } };
  const named = renderToStaticMarkup(createElement(module.exports.SourcePickers, { media, sources, onPick() {}, tokens: true }));
  assert.equal((named.match(/@Image1/g) || []).length, 1);
  assert.doesNotMatch(renderToStaticMarkup(createElement(module.exports.SourcePickers, { media, sources, onPick() {} })), /@Image1/);
});

test('empty positions do not render rows, over-limit warnings or numbered tokens', () => {
  for (const maxFiles of [1, 3]) {
    const html = renderToStaticMarkup(createElement(module.exports.SourcePickers, {
      media: { image: { maxFiles } }, sources: { image: [{}, { assetId: 'a', label: 'Real photo' }] }, onPick() {}, tokens: true,
    }));
    assert.equal((html.match(/data-icon="close"/g) || []).length, 1);
    assert.equal((html.match(/@Image1/g) || []).length, 1);
    assert.doesNotMatch(html, /@Image2|role="alert"/);
    assert.match(html, /Real photo/);
    if (maxFiles === 3) assert.match(html, /1\/3/);
  }
});

test('filtered picker controls address original source indexes', async () => {
  const interactive = { exports: {} };
  const react = require('react');
  new Function('require', 'module', 'exports', compiled)(id => {
    if (id === 'react') return { ...react, useState: value => [value, () => {}], useRef: current => ({ current }), useEffect() {} };
    if (id.endsWith('/pickedFileCheck.mjs')) return { checkPickedFile: async () => ({ ok: true }) };
    if (id.endsWith('/uploadConvert.mjs')) return { ...convert, needsConversion: () => false, prepareUpload: async file => file };
    return resolveImport(id);
  }, interactive, interactive.exports);
  const picks = [], moves = [];
  const tree = interactive.exports.SourcePickers({ media: { image: { maxFiles: 3 } },
    sources: { image: [{}, { needsUpload: true, label: 'Local' }, {}, { assetId: 'a' }] },
    onPick: (...args) => picks.push(args), onReorder: (...args) => moves.push(args),
  });
  const nodes = [];
  function visit(node) {
    if (Array.isArray(node)) node.forEach(visit);
    else if (node?.props) { nodes.push(node); visit(node.props.children); }
  }
  visit(tree);
  const buttonWithIcon = name => nodes.filter(node => node.type === 'button' && node.props.children?.props?.name === name);
  buttonWithIcon('close')[0].props.onClick();
  assert.deepEqual(picks, [['image', null, null, 1]]);
  buttonWithIcon('arrowDown')[0].props.onClick();
  buttonWithIcon('arrowUp')[0].props.onClick();
  assert.deepEqual(moves, [['image', 1, 3], ['image', 3, 1]]);
  const file = { name: 'reattached.png' };
  nodes.find(node => node.type === 'input' && !node.props['data-testid']).props.onChange({ target: { files: [file], value: 'file' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(picks[1], ['image', file, null, 1]);
});

test('compacting rows does not offer the first-position drawing action on a later source', () => {
  for (const maxFiles of [1, 3]) {
    const html = renderToStaticMarkup(createElement(module.exports.SourcePickers, {
      media: { image: { maxFiles } }, sources: { image: [{}, { file: { name: 'photo.png' } }] }, onPick() {}, onDraw() {},
    }));
    assert.match(html, /photo.png/);
    assert.doesNotMatch(html, />Draw</);
  }
});

test('every attachment control shows keyboard focus and is at least 48px both ways', () => {
  const html = renderToStaticMarkup(createElement(module.exports.SourcePickers, {
    media: { image: { maxFiles: 4 } }, onPick() {}, onReorder() {}, onLibrary() {}, onDraw() {},
    sources: { image: [{ file: { name: 'one.png' } }, { needsUpload: true, label: 'two.png' }, { assetId: 'a', label: 'three.png' }] },
  }));
  const labels = html.match(/<label [^>]*>/g) || [];
  assert.equal(labels.length, 2, 'Reattach and Add');
  for (const label of labels) {
    assert.match(label, /has-focus-visible:outline-2/);
    assert.match(label, /has-focus-visible:outline-vx-accent/);
  }
  assert.match(labels[0], /max-w-full/, 'the long Reattach wording wraps on a narrow phone');
  assert.equal((html.match(/Ready|localReady|libraryReady/g) || []).length, 2, 'a file that must be attached again is not called ready');
  const controls = [...labels, ...(html.match(/<button [^>]*>/g) || [])];
  assert.ok(controls.length >= 10);
  for (const control of controls) assert.ok(/min-h-12 min-w-12/.test(control) || /h-12 w-12/.test(control), control);
});

test('repeated file controls say which file they act on', () => {
  const html = renderToStaticMarkup(createElement(module.exports.SourcePickers, {
    media: { image: { maxFiles: 4 } }, onPick() {}, onReorder() {},
    sources: { image: [{ file: { name: 'one.png' } }, { assetId: 'a', label: 'two.png' }, { assetId: 'b' }] },
  }));
  const buttons = html.match(/<button [^>]*>/g) || [];
  assert.equal(buttons.length, 7);
  const targets = buttons.map(button => {
    const [own, row] = button.match(/aria-labelledby="([^"]*)"/)[1].split(' ');
    assert.ok(button.includes(`id="${own}"`) && /aria-label="[^"]+"/.test(button), button);
    return html.split(`id="${row}"`)[1].split('</span>')[0].replace(/^[^>]*>|<[^>]*>/g, '');
  });
  assert.equal(new Set(buttons.map(button => button.match(/aria-labelledby="([^"]*)"/)[1])).size, 7);
  assert.deepEqual([...new Set(targets)].map(target => target.slice(-7)), ['one.png', 'two.png', targets.at(-1).slice(-7)]);
  assert.match(targets.at(-1), / 3$/);
});
