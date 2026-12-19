import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
export function loadMusic(path, imports = {}, suffix = '') {
  const source = readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source + suffix, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? (id === 'react/jsx-runtime' ? require(id) : {}), loaded, loaded.exports);
  return loaded.exports;
}
export function musicHookHarness() {
  let cursor = 0, effects = [];
  const slots = [];
  const memo = (make, deps = []) => {
    const i = cursor++, old = slots[i];
    if (!old || deps.some((value, index) => !Object.is(value, old.deps[index]))) slots[i] = { deps, value: make() };
    return slots[i].value;
  };
  const hooks = {
      useState(initial) {
        const i = cursor++;
        if (!(i in slots)) {
          const slot = { value: typeof initial === 'function' ? initial() : initial };
          slot.set = next => { slot.value = typeof next === 'function' ? next(slot.value) : next; };
          slots[i] = slot;
        }
        return [slots[i].value, slots[i].set];
      },
      useRef: value => memo(() => ({ current: value }), []), useMemo: memo, useId: () => memo(() => ':r0:', []),
      useCallback: (value, deps) => memo(() => value, deps),
      useLayoutEffect(effect, deps) { hooks.useEffect(effect, deps); },
      useEffect(effect, deps) {
        const i = cursor++, old = slots[i];
        if (!old || deps.some((value, index) => !Object.is(value, old.deps[index]))) {
          effects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
        }
      },
  };
  return {
    hooks,
    render(call) { cursor = 0; effects = []; const result = call(); for (const effect of effects) effect(); return result; },
  };
}
