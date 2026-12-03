import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';

// gatewayFetch honours promptOnAuth: false, so a click that loads has to ask for the sign-in
// dialog itself. These run the components with their imports and hooks replaced.
const jsx = createRequire(import.meta.url)('react/jsx-runtime');
const anything = new Proxy(function stubbed() { return null; }, {
  get: (target, name) => (name === '__esModule' ? true : name === 'then' ? undefined : anything),
  apply: () => anything,
});

function load(file, { state = (value) => value, signedIn = true } = {}) {
  const calls = [], effects = [];
  const gatewayFetch = async (path, init) => { calls.push({ path, init }); return {}; };
  const react = {
    useState: (value) => [state(typeof value === 'function' ? value() : value), () => {}],
    useCallback: (fn) => fn, useMemo: (fn) => fn(), useRef: (current) => ({ current }),
    useEffect: (fn) => { effects.push(fn); }, lazy: () => anything, Suspense: anything,
  };
  const modules = (name) => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return jsx;
    if (name.endsWith('/gateway')) return { gatewayFetch };
    if (name.endsWith('/authClient')) return { getSession: () => (signedIn ? { access_token: 'test' } : null), onSessionChange: () => () => {}, getStoredUserId: () => null };
    if (name.endsWith('I18nProvider')) return { useI18n: () => ({ t: (id) => id }) };
    if (name === 'next/dynamic') return { __esModule: true, default: () => anything };
    return anything;
  };
  const source = readFileSync(`app/veyrnox/_components/music/${file}`, 'utf8') + '\nexport const __local = typeof MusicUploadsCollection === "function" ? MusicUploadsCollection : null;';
  const { code } = transformSync(source, { loader: 'jsx', jsx: 'automatic', format: 'cjs' });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(modules, module, module.exports);
  return { exports: module.exports, calls, effects };
}

/** Every element in a rendered tree, expanding nothing. */
function elements(node, out = []) {
  if (Array.isArray(node)) node.forEach((child) => elements(child, out));
  else if (node?.props) { out.push(node); Object.values(node.props).forEach((value) => elements(value, out)); }
  return out;
}

const text = (node) => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : '');
const button = (tree, label) => elements(tree).find((el) => el.type === 'button' && text(el).includes(label));

async function prompts(calls, click) {
  calls.length = 0;
  await click({ type: 'click' });
  assert.equal(calls.length, 1, 'the click loads once');
  assert.equal(calls[0].init.promptOnAuth, true);
}

const failed = (value) => (value === 'idle' ? 'error' : value);

for (const [name, props] of [['MusicHistoryCollection', {}], ['MusicHooksCollection', { songs: [] }], ['MusicCoverArtCollection', { songs: [] }]]) {
  test(`${name}: opening the tab loads silently, Retry may open sign-in`, async () => {
    const { exports, calls, effects } = load('MusicLibraryTabs.jsx', { state: failed });
    const tree = exports[name]({ active: true, ...props });
    const retry = elements(tree).find((el) => el.props.onRetry);
    await prompts(calls, retry.props.onRetry);

    calls.length = 0;
    const saved = globalThis.window;
    globalThis.window = { setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {} };
    try { effects[0](); } finally { globalThis.window = saved; }
    assert.equal(calls[0].init.promptOnAuth, false);
  });
}

test('Retry uploads may open sign-in', async () => {
  const { exports, calls } = load('MusicServerLibrary.jsx', { state: (value) => (value === '' ? 'failed' : value) });
  const tree = exports.__local({ active: true });
  await prompts(calls, button(tree, 'Retry uploads').props.onClick);
});

test('opening the owned-audio panel may open sign-in', async () => {
  const { exports, calls } = load('MusicSourceUploadPanel.jsx');
  const tree = exports.MusicSourceUploadPanel({ enabled: true, selectedId: '', onSelectionChange() {} });
  const open = elements(tree).find((el) => el.type === 'button' && /setOpen\(true\)/.test(String(el.props.onClick)));
  await prompts(calls, open.props.onClick);
});

test('Try another pair may open sign-in', async () => {
  const { exports, calls } = load('MusicLabsRank.jsx', { state: (value) => (value === '' ? 'failed' : value) });
  await prompts(calls, button(exports.MusicLabsRank(), 'Try another pair').props.onClick);
});

test('a creator profile read with a rejected session still opens sign-in', async () => {
  const { exports, calls, effects } = load('MusicPublicProfile.jsx');
  exports.MusicPublicProfile({ handle: 'someone' });
  effects[0]();
  assert.equal(calls[0].init.promptOnAuth, true);
});
