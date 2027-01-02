import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';

const { isNextRouterError } = createRequire(import.meta.url)('next/dist/client/components/is-next-router-error.js');
const navigation = createRequire(import.meta.url)('next/navigation');
const ROUTE = 'app/veyrnox/app/music/[[...path]]/page.js';
const UUID = '11111111-2222-4333-8444-555555555555';

async function visit(path, { inBrowser = false, production = true, flags = '{}' } = {}) {
  const before = { ...process.env };
  Object.assign(process.env, { APP_RUNTIME_FLAGS: flags, NODE_ENV: production ? 'production' : 'test' });
  try {
    const f = fixture('en', `/app/music/${path.join('/')}`, { moduleMocks: {
      'next/navigation': { ...navigation, usePathname: () => `/app/music/${path.join('/')}` },
      ...(inBrowser && { react: { ...React, useSyncExternalStore: (_subscribe, snapshot) => snapshot() } }),
    } });
    const page = await f.load(ROUTE).default({ params: Promise.resolve({ path }), searchParams: Promise.resolve({}) });
    return f.render(page);
  } finally { process.env = before; }
}

for (const path of [['nowhere'], ['videos', 'nowhere'], ['videos', 'new']]) {
  test(`/app/music/${path.join('/')} is answered "not found" by the browser, not by the server`, async () => {
    assert.equal(await visit(path), '');
    await assert.rejects(visit(path, { inBrowser: true }), (error) => isNextRouterError(error) && /;404/.test(error.digest));
  });
}

test('a saved video still opens while new ones are switched off', async () => {
  assert.match(await visit(['videos', UUID]), /aria-busy="true"/);
});
