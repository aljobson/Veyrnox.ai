import * as React from 'react';
import { fixture } from './publicSiteRender.mjs';
import { appMessagesFor } from '../../lib/i18n/appMessages.mjs';
import { CATALOGS } from '../../lib/i18n/catalogs.mjs';
import { translator } from '../../lib/i18n/translate.mjs';

export const messages = { ...CATALOGS.en, ...await appMessagesFor('en') };
export const t = translator('en', messages);
const i18n = { useI18n: () => ({ t, locale: 'en' }) };
const changed = (a, b) => !a || !b || a.length !== b.length || a.some((value, i) => !Object.is(value, b[i]));

// Runs a real page component with working hooks, so a test can press the controls a person sees.
export function mount(file, name, { props = {}, mocks = {}, expose = [] } = {}) {
  const slots = new Map();
  let frame, effects = [];
  const slot = (make) => {
    const list = frame.list, i = frame.i++;
    if (!(i in list)) list[i] = make();
    return list[i];
  };
  const hooks = {
    ...React,
    useState(initial) {
      const cell = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
      return [cell.value, (next) => { cell.value = typeof next === 'function' ? next(cell.value) : next; }];
    },
    useId: () => slot(() => ({ id: `id${slots.size}-${frame.i}` })).id,
    useRef: (initial) => slot(() => ({ current: initial })),
    useCallback(fn, deps) { const cell = slot(() => ({})); if (changed(cell.deps, deps)) Object.assign(cell, { fn, deps }); return cell.fn; },
    useMemo(fn, deps) { const cell = slot(() => ({})); if (changed(cell.deps, deps)) Object.assign(cell, { value: fn(), deps }); return cell.value; },
    useEffect(fn, deps) {
      const cell = slot(() => ({}));
      if (changed(cell.deps, deps)) { cell.deps = deps; effects.push(() => { cell.stop?.(); cell.stop = fn(); }); }
    },
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
  const f = fixture('en', '/app/publish', {
    messages, signedIn: true, expose: { [file]: expose },
    moduleMocks: {
      react: hooks,
      ...Object.fromEntries([4, 5].map((n) => [`${'../'.repeat(n)}components/I18nProvider`, i18n])),
      ...Object.fromEntries([2, 3].map((n) => [`${'../'.repeat(n)}_components/ConfirmDialog`, { ConfirmDialog: 'confirm-dialog' }])),
      ...mocks,
    },
  });
  const Component = f.load(file)[name];
  let tree;
  function expand(node, path) {
    if (Array.isArray(node)) return node.map((child, i) => expand(child, `${path}/${child?.key ?? i}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const outer = frame;
      if (!slots.has(path)) slots.set(path, []);
      frame = { list: slots.get(path), i: 0 };
      const out = node.type(node.props);
      frame = outer;
      return expand(out, `${path}>`);
    }
    return { type: node.type, key: node.key, props: node.props, children: [expand(node.props.children, `${path}.`)].flat(Infinity) };
  }
  const render = () => { tree = expand(React.createElement(Component, props), 'root'); };
  const walk = (node) => Array.isArray(node) ? node.flatMap(walk) : node && typeof node === 'object' ? [node, ...node.children.flatMap(walk)] : [];
  const read = (node) => Array.isArray(node) ? node.map(read).join('') : node && typeof node === 'object' ? node.children.map(read).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  const nodes = (...from) => walk(from.length ? from[0] : tree);
  const text = (...from) => read(from.length ? from[0] : tree);
  async function settle() {
    for (let i = 0; i < 4; i++) {
      render();
      const due = effects; effects = [];
      for (const run of due) run();
      await new Promise((resolve) => setImmediate(resolve));
    }
    render();
  }
  const buttons = (label) => nodes().filter((node) => node.type === 'button' && text(node) === label);
  return {
    settle, nodes, text, buttons,
    dialog: () => nodes().find((node) => node.type === 'confirm-dialog'),
    async act(run) { await run(); await settle(); },
    async click(label, index = 0) {
      const found = buttons(label)[index];
      if (!found) throw new Error(`no button: ${label} in: ${text()}`);
      await found.props.onClick({ preventDefault() {} }); await settle();
    },
  };
}
