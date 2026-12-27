import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import { promptCount } from './promptCount.mjs';
import * as promptOptions from '../../app/veyrnox/_lib/videoPromptOptions.mjs';
import * as navigation from '../../app/veyrnox/_lib/studioNavigation.js';
import * as plain from '../../app/veyrnox/_lib/plainPrompt.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const flow = resolve(root, 'app/veyrnox/app/create');
const shared = resolve(root, 'app/veyrnox/_components/create');
const sources = new Map();
// Execute the extracted hooks and render pieces with the original harness's transport and hook mocks.
// Stateful shared UI is represented by its public slots; its DOM contracts have separate component tests.
export function loadCreateFlow(external, transform = (file, text) => text) {
  const cache = new Map(), expanded = new Set();
  const element = (type, props) => expanded.has(type) ? type(props) : jsx.jsx(type, props);
  const slots = {
    CreateShell: props => jsx.jsx('main', { children: [props.switcher, props.form, props.results] }),
    CreateControlMenu: props => jsx.jsx('div', { ...props, 'data-assistant-target': props.assistantTarget }),
    PromptBox: ({ replacement, footer, children, counter, ...props }) => jsx.jsx(jsx.Fragment, { children: [replacement || jsx.jsx('textarea', props), children, footer, counter] }),
    PricedGenerateButton: ({ label, price, ariaLabel, describedBy, assistantTarget, ...props }) => jsx.jsx('button', { ...props, 'aria-label': ariaLabel, 'aria-describedby': describedBy, 'data-assistant-target': assistantTarget, children: price == null ? label : `${label} · ${price}` }),
  };
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const name = file.split('/').at(-1).replace('.js', '');
    if (file.startsWith(shared) && slots[name]) { expanded.add(slots[name]); return { [name]: slots[name] }; }
    const text = transform(file, readFileSync(file, 'utf8')), key = `${file}\0${text}`;
    if (!sources.has(key)) sources.set(key, ts.transpileModule(text, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
    const module = { exports: {} };
    cache.set(file, module.exports);
    new Function('require', 'module', 'exports', sources.get(key))(id => {
      if (id === 'react/jsx-runtime') return { ...jsx, jsx: element, jsxs: element };
      if (id.endsWith('/HardPaywallFlag')) return { usePaidPress: () => (_, send) => send };
      if (id.endsWith('/_components/PromptCount')) return promptCount;
      if (id.endsWith('/_lib/videoPromptOptions.mjs')) return promptOptions;
      if (id.endsWith('/_lib/studioNavigation.js')) return navigation;
      if (id.endsWith('/_lib/plainPrompt.mjs')) return plain;
      const local = id.startsWith('.') ? resolve(dirname(file), id.endsWith('.js') ? id : id + '.js') : '';
      if (local.startsWith(flow + '/') || local.startsWith(shared + '/')) return load(local);
      return external(id);
    }, module, module.exports);
    if (name.startsWith('Create') || name === 'StatusLine') for (const value of Object.values(module.exports)) if (typeof value === 'function') expanded.add(value);
    return module.exports;
  }
  return load(resolve(flow, 'page.js'));
}
