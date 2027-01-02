// Runs the real Music components and hooks without a browser. Everything inside the Music folders is the shipped
// source; only the outside world (network, paywall, sign-in, audio players) is replaced.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { translator } from '../../lib/i18n/translate.mjs';
import ENGLISH from '../../lib/i18n/messages/app/en.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const compiled = new Map();

function compile(file) {
  if (!compiled.has(file)) {
    compiled.set(file, ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  return compiled.get(file);
}

function locate(id, from) {
  const base = path.resolve(path.dirname(from), id);
  return ['', '.js', '.jsx', '.mjs'].map((ending) => base + ending).find((file) => path.extname(file) && existsSync(file));
}

function loader(react, outside) {
  const loaded = new Map();
  const load = (file) => {
    if (!loaded.has(file)) {
      const target = { exports: {} };
      loaded.set(file, target);
      new Function('require', 'module', 'exports', compile(file))((id) => {
        if (id === 'react') return react;
        if (!id.startsWith('.')) return require(id);
        const name = path.relative(ROOT, path.resolve(path.dirname(file), id)).replace(/\.(mjs|jsx?)$/, '');
        return outside[name] ?? load(locate(id, file));
      }, target, target.exports);
    }
    return loaded.get(file).exports;
  };
  return (name) => load(path.join(ROOT, name));
}

/** State, refs and effects for one mounted component. */
function runtime() {
  const slots = [];
  const effects = [];
  let cursor = 0;
  let stale = true;
  const changed = (old, deps) => !old || !deps || deps.some((value, index) => !Object.is(value, old.deps?.[index]));
  const react = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) {
        const slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next;
          if (!Object.is(value, slot.value)) { slot.value = value; stale = true; }
        };
        slots[i] = slot;
      }
      return [slots[i].value, slots[i].set];
    },
    useRef(value) { const i = cursor++; return slots[i] ||= { current: value }; },
    useMemo(make, deps) { const i = cursor++; if (changed(slots[i], deps)) slots[i] = { deps, value: make() }; return slots[i].value; },
    useCallback(fn, deps) { const i = cursor++; if (changed(slots[i], deps)) slots[i] = { deps, value: fn }; return slots[i].value; },
    useEffect(run, deps) {
      const i = cursor++;
      if (!changed(slots[i], deps)) return;
      const slot = { deps, cleanup: slots[i]?.cleanup };
      slots[i] = slot;
      effects.push(() => { slot.cleanup?.(); slot.cleanup = run() || null; });
    },
    useId: () => 'test',
  };
  return {
    react,
    async settle(render) {
      for (let quiet = 0; quiet < 3;) {
        quiet = stale || effects.length ? 0 : quiet + 1;
        if (stale) { stale = false; cursor = 0; render(); }
        for (const run of effects.splice(0)) run();
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

// Parts of a window with no state of their own are drawn in place, so their words and buttons can be found.
const draw = (node) => (typeof node?.type === 'function' ? draw(node.type(node.props)) : node);

/** Every element, with whether a browser would refuse to use it: disabled itself or inside a disabled fieldset. */
function* walk(tree, locked = false) {
  for (const child of [tree].flat(Infinity)) {
    const node = draw(child);
    if (!node?.props) continue;
    const off = locked || Boolean(node.props.disabled);
    yield { node, off };
    yield* walk(node.props.children, locked || (node.type === 'fieldset' && Boolean(node.props.disabled)));
  }
}

const words = (tree) => [tree].flat(Infinity).map(draw)
  .map((node) => (node?.props ? words(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '')).join('');
const isField = (node) => ['input', 'textarea', 'select'].includes(node.type) || (node.type === 'button' && 'aria-pressed' in node.props);

/** A browser's storage. It outlives a window, as the real one does. Values longer than `limit` do not fit. */
export function browserStorage({ limit = Infinity } = {}) {
  const kept = new Map();
  return {
    limit,
    get length() { return kept.size; },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (name) => kept.get(name) ?? null,
    setItem(name, value) { if (String(value).length > this.limit) throw new Error('no room'); kept.set(name, String(value)); },
    removeItem: (name) => { kept.delete(name); },
  };
}

/**
 * Mounts a component: `source` is its file (then `name` is the export), or a function that builds it from loaded files.
 * `outside` replaces modules by their path from the project root, without the ending.
 */
export async function mount(t, source, name, props, { gatewayFetch, storage = browserStorage(), account = 'account-1', outside = {} }) {
  const before = Object.fromEntries(['window', 'document', 'localStorage', 'sessionStorage'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const timers = new Map();
  let nextTimer = 0;
  const start = (fn) => { timers.set(++nextTimer, fn); return nextTimer; };
  const listening = { addEventListener() {}, removeEventListener() {} };
  let yes = true;
  let question = '';
  let focused = null;
  const globals = {
    window: { ...listening, confirm: (asked) => { question = asked; return yes; }, localStorage: storage, sessionStorage: storage, setTimeout: start, setInterval: start, clearTimeout: (id) => timers.delete(id), clearInterval: (id) => timers.delete(id) },
    document: listening, localStorage: storage, sessionStorage: storage,
  };
  const enter = () => { for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); };
  enter();
  t.after(() => { for (const [key, old] of Object.entries(before)) { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key]; } });

  const run = runtime();
  const load = loader(run.react, {
    'app/veyrnox/_lib/gateway': { gatewayFetch, notifyBalanceChanged() {}, makeIdempotencyKey: () => crypto.randomUUID() },
    'app/lib/authClient': { getStoredUserId: () => account, getSession: () => ({ user: { id: account } }) },
    'components/I18nProvider': { useI18n: () => ({ t: translator('en', ENGLISH), locale: 'en' }) },
    'app/veyrnox/_components/HardPaywallFlag': { usePaidPress: () => (_details, send) => send },
    'app/veyrnox/_lib/useMusicCelebrations': { useMusicCelebrations: () => () => {} },
    'app/veyrnox/_lib/useMusicAudioSrc': { MusicPrivateAudio: ({ src }) => (src ? '[player]' : null) },
    'app/veyrnox/_components/AudioBar': { VxAudio: () => null },
    ...outside,
  });
  const Component = typeof source === 'function' ? source(load) : load(source)[name];
  let tree;
  const settle = () => {
    enter();
    return run.settle(() => {
      tree = Component(props);
      for (const { node } of walk(tree)) if (node.props.ref) node.props.ref.current = { focus() { focused = words(node); } };
    });
  };
  const button = (label) => [...walk(tree)].find(({ node }) => node.type === 'button' && (label instanceof RegExp ? label.test(words(node)) : words(node) === label));
  await settle();
  return {
    settle,
    get tree() { return tree; },
    text: () => words(tree),
    fields: () => [...walk(tree)].filter(({ node }) => isField(node)),
    /** The words of whatever the keyboard is on. */
    focused: () => focused,
    /** The last "are you sure" the person was asked. */
    asked: () => question,
    /** What each field shows now. */
    shown: () => [...walk(tree)].filter(({ node }) => isField(node)).map(({ node }) => node.props.checked ?? node.props['aria-pressed'] ?? node.props.value),
    canPress: (label) => { const found = button(label); return Boolean(found && !found.off); },
    async press(label) {
      const found = button(label);
      if (!found || found.off) throw new Error(`No usable button ${label} in: ${words(tree)}`);
      focused = words(found.node);
      if (found.node.props.type === 'submit') [...walk(tree)].find(({ node }) => node.type === 'form').node.props.onSubmit({ preventDefault() {} });
      else found.node.props.onClick({});
      await settle();
    },
    /** Changes a field as a person would. False when the browser would not let them. */
    async change({ node, off }) {
      if (off) return false;
      if (node.type === 'button') node.props.onClick({});
      else node.props.onChange({ target: { checked: !node.props.checked, value: otherValue(node) } });
      await settle();
      return true;
    },
    async fill(value) {
      for (const { node } of this.fields()) {
        if (node.type === 'textarea') node.props.onChange({ target: { value } });
        else if (node.props.type === 'checkbox') node.props.onChange({ target: { checked: true } });
        else if (node.type === 'select' && !node.props.value) node.props.onChange({ target: { value: otherValue(node) } });
      }
      await settle();
    },
    /** How the person answers the browser's own "are you sure". */
    answer(value) { yes = value; },
    async tick() { for (const fn of [...timers.values()]) fn(); await settle(); },
    close() { run.unmount(); timers.clear(); },
  };
}

function otherValue(node) {
  if (node.type === 'select') return [...walk(node.props.children)].map((option) => option.node.props.value).find((value) => value && value !== node.props.value);
  if (['number', 'range'].includes(node.props.type)) return String(Number(node.props.value) + 1);
  return `${node.props.value ?? ''} and something else`;
}
