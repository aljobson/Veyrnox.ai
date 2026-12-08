import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const tick = () => new Promise(resolve => setImmediate(resolve));
function events() {
  const listeners = new Map();
  return {
    visibilityState: 'visible',
    addEventListener(key, fn) { if (!listeners.has(key)) listeners.set(key, new Set()); listeners.get(key).add(fn); },
    removeEventListener(key, fn) { listeners.get(key)?.delete(fn); },
    dispatch(key) { for (const fn of listeners.get(key) || []) fn(); },
    count() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0); },
  };
}
function harness() {
  let si = 0, ri = 0, ei = 0;
  const values = [], refs = [], effects = [], reads = [], pending = [];
  const fakeReact = {
    useState(initial) { const at = si++; if (!(at in values)) values[at] = initial; return [values[at], value => { values[at] = value; }]; },
    useRef(initial) { return refs[ri++] ||= { current: initial }; },
    useCallback: value => value,
    useEffect(fn, deps) {
      const at = ei++, previous = effects[at];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) pending.push(() => { previous?.cleanup?.(); effects[at] = { deps, cleanup: fn() }; });
    },
  };
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/useVideoBalance.js', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => id === 'react' ? fakeReact : { gatewayFetch(path) {
    assert.equal(path, '/balance');
    return new Promise((resolve, reject) => reads.push({ resolve, reject }));
  } }, output, output.exports);
  const original = { window: globalThis.window, document: globalThis.document };
  globalThis.window = events(); globalThis.document = events();
  return {
    reads,
    render(account = 'a') { si = ri = ei = 0; const result = output.exports.useVideoBalance(account); while (pending.length) pending.shift()(); return result; },
    close() { effects.forEach(effect => effect.cleanup?.()); globalThis.window = original.window; globalThis.document = original.document; },
  };
}

test('music balance ignores old reads and quote seeds after a newer focus refresh', async () => {
  const h = harness();
  try {
    const initialQuote = h.render().captureBalance(); h.reads[0].resolve({ balance: 600 }); await tick();
    h.render().seedBalance(900, initialQuote);
    assert.equal(h.render().balance, 600);
    const quoteToken = h.render().captureBalance();
    window.dispatch('focus'); h.reads[1].resolve({ balance: 120 }); await tick();
    h.render().seedBalance(500, quoteToken); assert.equal(h.render().balance, 120);
    window.dispatch('veyrnox:balance-changed'); window.dispatch('focus');
    h.reads[3].resolve({ balance: 50 }); await tick(); h.reads[2].resolve({ balance: 900 }); await tick();
    assert.equal(h.render().balance, 50);
    const fresh = h.render().captureBalance(); h.render().seedBalance(42, fresh);
    assert.equal(h.render().balance, 42);
    document.visibilityState = 'hidden'; document.dispatch('visibilitychange'); assert.equal(h.reads.length, 4);
    document.visibilityState = 'visible'; document.dispatch('visibilitychange'); assert.equal(h.reads.length, 5);
  } finally { h.close(); }
});

test('switching accounts resets the chip and invalidates old quotes and pending reads', async () => {
  const h = harness();
  try {
    h.render(); h.reads[0].resolve({ balance: 800 }); await tick();
    const old = h.render(); const token = old.captureBalance(); window.dispatch('focus');
    assert.equal(h.render('b').balance, null);
    old.seedBalance(1000, token); h.reads[1].resolve({ balance: 700 }); await tick();
    assert.equal(h.render('b').balance, null);
    h.reads[2].resolve({ balance: 20 }); await tick(); assert.equal(h.render('b').balance, 20);
    h.render(null); assert.equal(window.count() + document.count(), 0);
  } finally { h.close(); }
});
