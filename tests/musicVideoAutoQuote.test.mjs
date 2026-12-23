import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as storyboard from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import * as promptRules from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import * as plain from '../app/veyrnox/_lib/plainPrompt.mjs';
import * as model from '../app/veyrnox/_lib/music/video/model.mjs';
import englishMusicVideo from '../lib/i18n/messages/app/en/music-video.mjs';
const require = createRequire(import.meta.url);
const tick = () => new Promise(resolve => setImmediate(resolve));
const find = (node, predicate) => Array.isArray(node) ? node.map(child => find(child, predicate)).find(Boolean) : node && typeof node === 'object' ? predicate(node) ? node : find(node.props?.children, predicate) : null;
function harness() {
  let si = 0, ri = 0, ei = 0, timerId = 0;
  const values = [], refs = [], effects = [], queued = [], timers = new Map(), calls = [];
  const fakeReact = {
    useState(initial) { const at = si++; if (!(at in values)) values[at] = typeof initial === 'function' ? initial() : initial; return [values[at], value => { values[at] = typeof value === 'function' ? value(values[at]) : value; }]; },
    useRef(initial) { return refs[ri++] ||= { current: initial }; },
    useCallback: fn => fn,
    useEffect(fn, deps) { const at = ei++, previous = effects[at]; if (!deps || !previous || deps.some((value, i) => value !== previous.deps[i])) queued.push(() => { previous?.cleanup?.(); effects[at] = { deps, cleanup: fn() }; }); },
  };
  const form = { song: { versionId: 'song', singer: null }, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' }, look: 'Noir', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['A street', 'A stage'], edited: [false, false] }, beat: { cutsMs: null, captions: null }, markPressed() {} };
  form.modelOf = () => model.MUSIC_VIDEO_MODEL;
  const press = { held: false, busy: false, bought: () => null, clearError() {}, pending: [], press() {} };
  const imports = {
    react: fakeReact, '__form': { current: form },
    './VideoParts': { useVideoText: () => ({ t: key => key }) },
    './useVideoBalance': { useVideoBalance: () => ({ balance: 100, captureBalance: () => 1, seedBalance() {} }) },
    './useVideoPress': { useVideoPress: () => press },
    './VideoDraft': { DRAFT_FORMAT: 2, pressedWith: () => null, readVideoDraft: () => null, saveVideoDraft() {}, clearVideoDraft() {}, saveVideoWords() {} },
    '../../../_lib/music/video/storyboard.mjs': storyboard,
    '../../../_lib/music/video/promptRules.mjs': promptRules,
    '../../../_lib/music/video/model.mjs': model,
    '../../../_lib/useCatalog': { useCatalog: () => ({ models: [] }) },
    '../../../_lib/plainPrompt.mjs': plain,
    '../../../../../lib/i18n/messages/app/en/music-video.mjs': { __esModule: true, default: englishMusicVideo },
    '../../../_lib/gateway': { gatewayFetch(path, options) { assert.equal(path, '/music/videos/quote'); return new Promise((resolve, reject) => calls.push({ body: options.body, resolve, reject })); } },
  };
  let source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  source = source.replace('const form = useVideoForm({ account, initialSong, models, ownAudio });', "const form = require('__form').current;") + '\nexport { VideoForm };';
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => imports[id] || (id === 'react/jsx-runtime' ? require(id) : new Proxy({}, { get: () => () => null })), output, output.exports);
  const original = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  globalThis.setTimeout = (fn, delay) => { assert.equal(delay, 1200); timers.set(++timerId, fn); return timerId; };
  globalThis.clearTimeout = id => timers.delete(id);
  const render = () => { si = ri = ei = 0; const tree = output.exports.VideoForm({ account: 'a', beats: false }); while (queued.length) queued.shift()(); return tree; };
  return {
    form, calls, timers, render,
    receipt() { return find(render(), node => node.props.oneScreen); },
    fire() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); },
    close() { effects.forEach(effect => effect.cleanup?.()); Object.assign(globalThis, original); },
  };
}

test('quotes debounce edits once per body and opening More does not schedule another request', async () => {
  const h = harness();
  try {
    h.render(); assert.equal(h.timers.size, 1); assert.equal(h.calls.length, 0);
    h.form.look = 'Sunlit'; h.render(); assert.equal(h.timers.size, 1);
    h.fire(); assert.equal(h.calls.length, 1); assert.match(h.calls[0].body, /Sunlit/);
    h.calls[0].resolve({ quote_id: 'q', total_credits: 79 }); await tick();
    const before = h.receipt().props.quote; assert.equal(before.total_credits, 79);
    const more = find(h.render(), node => node.props.keepMounted && node.props.onOpenChange);
    more.props.onOpenChange(true); h.render(); h.fire();
    assert.equal(h.calls.length, 1); assert.equal(h.receipt().props.quote, before);
    more.props.onOpenChange(false); h.render(); h.fire(); assert.equal(h.calls.length, 1);
    h.form.look = 'Noir'; h.render(); h.fire(); assert.equal(h.calls.length, 2);
  } finally { h.close(); }
});

test('late quote responses cannot price edited input and failures permit explicit retry only', async () => {
  const h = harness();
  try {
    h.render(); h.fire();
    h.form.look = 'New look'; h.render(); h.fire(); assert.equal(h.calls.length, 2);
    h.calls[0].resolve({ quote_id: 'old', total_credits: 5 }); await tick(); assert.equal(h.receipt().props.quote, null);
    h.calls[1].reject({ code: 'rate_limited', retryAfter: 5 }); await tick();
    const failed = h.receipt(); assert.equal(failed.props.quoteError.code, 'rate_limited');
    h.render(); h.fire(); assert.equal(h.calls.length, 2);
    const retry = failed.props.onQuote(); assert.equal(h.calls.length, 3);
    h.calls[2].resolve({ quote_id: 'fresh', total_credits: 42 }); await retry;
    assert.equal(h.receipt().props.quote.quote_id, 'fresh');
    h.form.look = 'Third look'; h.render(); assert.equal(h.receipt().props.quote, null);
  } finally { h.close(); }
});
