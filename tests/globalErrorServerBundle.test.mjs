import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// Every language but English reaches the error page after mount, so only the browser needs the catalogs. A
// server copy cost the production Worker megabytes (scripts/check-worker-size.mjs).
async function catalogsIn(server) {
  const result = await build({
    entryPoints: ['app/global-error.js'], bundle: true, write: false, metafile: true, logLevel: 'silent',
    format: 'esm', minifySyntax: true, treeShaking: true, loader: { '.js': 'jsx' }, jsx: 'automatic',
    external: ['react', 'react/*', 'next', 'next/*'], platform: 'node',
    define: server ? { window: 'undefined' } : {},
  });
  const [output] = Object.values(result.metafile.outputs);
  return Object.entries(output.inputs)
    .filter(([path, { bytesInOutput }]) => bytesInOutput > 0
      && /lib\/i18n\/messages\/(?!en\.mjs|studiothreedotPublic\.mjs|presets\/en\/)/.test(path))
    .map(([path]) => path);
}

test('the server copy of the error page carries no other language', async () => {
  assert.deepEqual(await catalogsIn(true), []);
});

test('the browser copy of the error page keeps every language', async () => {
  const found = await catalogsIn(false);
  for (const locale of ['es', 'zh', 'hi', 'ar', 'fr', 'pt', 'ru', 'ja', 'de', 'ko']) {
    assert.ok(found.some((path) => path.endsWith(`messages/${locale}.mjs`)), locale);
  }
});

// Runs the page's own effect with a stand-in for React, so the language really arrives after mount.
async function mountAt(pathname) {
  const stubs = { name: 'stubs', setup(b) {
    b.onResolve({ filter: /^react(\/jsx-runtime)?$|components\/(ErrorRecovery|I18nProvider)$/ }, ({ path }) => ({ path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `
      const h = globalThis.__globalErrorHooks;
      export const useEffect = h.useEffect, useState = h.useState;
      export const useSyncExternalStore = (_, browser) => browser();
      export const jsx = () => null, jsxs = jsx, I18nProvider = jsx; export default jsx;` }));
  } };
  const { outputFiles: [file] } = await build({
    entryPoints: ['app/global-error.js'], bundle: true, write: false, logLevel: 'silent', format: 'esm',
    platform: 'node', loader: { '.js': 'jsx' }, jsx: 'automatic', plugins: [stubs],
  });
  let effect;
  const set = [];
  globalThis.__globalErrorHooks = { useEffect: (run) => { effect = run; }, useState: (first) => [first, (value) => set.push(value)] };
  globalThis.window = { location: { pathname } };
  try {
    const url = `data:text/javascript;base64,${Buffer.from(`${file.text}\n//${pathname}${Math.random()}`).toString('base64')}`;
    (await import(url)).default({ retry() {} });
    return { set, cleanup: effect() };
  } finally {
    delete globalThis.__globalErrorHooks;
    delete globalThis.window;
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

for (const locale of ['ar', 'ru', 'ja']) {
  test(`the ${locale} error page receives its own words after mount`, async () => {
    const { set } = await mountAt(`/${locale}/social-cinema`);
    await settle();
    const { default: own } = await import(`../lib/i18n/messages/${locale}.mjs`);
    assert.equal(set.length, 1);
    assert.equal(set[0]['recovery.body'], own['recovery.body']);
  });
}

test('an error page that has gone away sets nothing', async () => {
  const { set, cleanup } = await mountAt('/ar/social-cinema');
  cleanup();
  await settle();
  assert.deepEqual(set, []);
});
