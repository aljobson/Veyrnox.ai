import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import {
  createMusicAbortGuard,
  isBenignMusicAbort,
  isBenignMusicAssetPath,
  resolveExpectedOrigin,
} from '../e2e/musicRequestGuard.mjs';

const SERVER_ORIGIN = 'http://127.0.0.1:4402';
const PREVIEW_ORIGIN = 'http://127.0.0.1:4403';

function fakeRequest({
  url,
  method = 'GET',
  errorText = 'net::ERR_ABORTED',
  navigation = false,
  frame = null,
}) {
  return {
    url: () => url,
    method: () => method,
    failure: () => (errorText === null ? null : { errorText }),
    isNavigationRequest: () => navigation,
    frame: () => frame,
  };
}

function fakePage() {
  const emitter = new EventEmitter();
  const mainFrame = { name: 'main' };
  emitter.mainFrame = () => mainFrame;
  return { page: emitter, mainFrame, childFrame: { name: 'child' } };
}

test('resolveExpectedOrigin normalizes exact scheme, host, and port', () => {
  assert.equal(resolveExpectedOrigin('http://127.0.0.1:4402/music', SERVER_ORIGIN), SERVER_ORIGIN);
  assert.equal(resolveExpectedOrigin('http://127.0.0.1:4403/app/music/create?mode=custom', PREVIEW_ORIGIN), PREVIEW_ORIGIN);
  assert.equal(resolveExpectedOrigin(undefined, PREVIEW_ORIGIN), PREVIEW_ORIGIN);
  assert.equal(resolveExpectedOrigin('not-a-url', SERVER_ORIGIN), SERVER_ORIGIN);
});

test('negative controls: stationary-page unrelated reads are never ignored', () => {
  for (const origin of [SERVER_ORIGIN, PREVIEW_ORIGIN]) {
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${origin}/api/unrelated`, method: 'GET' }), { expectedOrigin: origin }),
      false,
      `stationary GET ${origin}/api/unrelated must be retained as a failure`,
    );
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${origin}/api/unrelated`, method: 'HEAD' }), { expectedOrigin: origin }),
      false,
      `stationary HEAD ${origin}/api/unrelated must be retained as a failure`,
    );
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${origin}/api/status`, method: 'GET' }), { expectedOrigin: origin }),
      false,
      `stationary GET ${origin}/api/status must be retained as a failure`,
    );
  }
});

test('negative controls: cross-port, cross-host, and cross-scheme aborts are never ignored', () => {
  const crossOriginCases = [
    { url: 'http://localhost:9999/api/unrelated', method: 'HEAD', label: 'cross-port localhost HEAD' },
    { url: 'http://127.0.0.1:9999/api/unrelated', method: 'GET', label: 'cross-port 127.0.0.1 GET' },
    { url: 'http://127.0.0.1:9999/icon.svg', method: 'GET', label: 'cross-port icon.svg' },
    { url: 'http://127.0.0.1:4403/icon.svg', method: 'GET', label: 'wrong-suite port icon.svg' },
    { url: 'http://localhost:4402/icon.svg', method: 'GET', label: 'hostname mismatch localhost vs 127.0.0.1' },
    { url: 'https://127.0.0.1:4402/icon.svg', method: 'GET', label: 'scheme mismatch https vs http' },
    { url: 'http://localhost:9999/_next/static/webpack/abc.webpack.hot-update.json', method: 'GET', label: 'cross-port HMR' },
  ];

  for (const item of crossOriginCases) {
    assert.equal(
      isBenignMusicAbort(fakeRequest(item), { expectedOrigin: SERVER_ORIGIN, isNavigating: false, isTearingDown: false }),
      false,
      `${item.label} stationary must fail`,
    );
    assert.equal(
      isBenignMusicAbort(fakeRequest(item), { expectedOrigin: SERVER_ORIGIN, isNavigating: true, isTearingDown: true }),
      false,
      `${item.label} even during navigation/teardown must fail`,
    );
  }
});

test('negative controls: mutating methods and non-abort errors are never ignored', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/v1/music/generations`, method }), {
        expectedOrigin: SERVER_ORIGIN,
        isNavigating: true,
        isTearingDown: true,
      }),
      false,
      `${method} net::ERR_ABORTED must be retained`,
    );
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/icon.svg`, method }), {
        expectedOrigin: SERVER_ORIGIN,
      }),
      false,
      `${method} on /icon.svg must be retained`,
    );
  }

  for (const errorText of ['net::ERR_FAILED', 'net::ERR_CONNECTION_REFUSED', '', null]) {
    assert.equal(
      isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/icon.svg`, method: 'GET', errorText }), {
        expectedOrigin: SERVER_ORIGIN,
        isNavigating: true,
        isTearingDown: true,
      }),
      false,
      `GET with ${String(errorText)} must be retained`,
    );
  }
});

test('negative controls: malformed inputs and path spoofing fail closed', () => {
  assert.equal(isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/icon.svg` }), { expectedOrigin: '' }), false);
  assert.equal(isBenignMusicAbort(fakeRequest({ url: 'not-a-url' }), { expectedOrigin: SERVER_ORIGIN }), false);
  assert.equal(isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/icon.svg/extra` }), { expectedOrigin: SERVER_ORIGIN }), false);
  assert.equal(isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/icon.svg` }), { expectedOrigin: SERVER_ORIGIN }), false);
  assert.equal(
    isBenignMusicAbort(
      fakeRequest({ url: `${SERVER_ORIGIN}/_next/static/webpack/../../api/unrelated.hot-update.json` }),
      { expectedOrigin: SERVER_ORIGIN },
    ),
    false,
  );
  assert.equal(
    isBenignMusicAbort(
      fakeRequest({ url: `${SERVER_ORIGIN}/_next/static/chunks/app/page.js` }),
      { expectedOrigin: SERVER_ORIGIN },
    ),
    false,
  );
  assert.equal(isBenignMusicAssetPath('/api/unrelated'), false);
});

test('positive controls: documented exact-origin icon and webpack HMR aborts are filtered', () => {
  assert.equal(
    isBenignMusicAbort(fakeRequest({ url: `${PREVIEW_ORIGIN}/icon.svg?5faf9fd8d66d9c20`, method: 'GET' }), {
      expectedOrigin: PREVIEW_ORIGIN,
    }),
    true,
  );
  assert.equal(
    isBenignMusicAbort(fakeRequest({ url: `${PREVIEW_ORIGIN}/icon.svg`, method: 'HEAD' }), {
      expectedOrigin: PREVIEW_ORIGIN,
    }),
    true,
  );
  assert.equal(
    isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/favicon.ico`, method: 'GET' }), {
      expectedOrigin: SERVER_ORIGIN,
    }),
    true,
  );
  assert.equal(
    isBenignMusicAbort(
      fakeRequest({ url: `${SERVER_ORIGIN}/_next/static/webpack/d41d8cd98f00b204.webpack.hot-update.json`, method: 'GET' }),
      { expectedOrigin: SERVER_ORIGIN },
    ),
    true,
  );
  assert.equal(
    isBenignMusicAbort(
      fakeRequest({ url: `${SERVER_ORIGIN}/_next/static/webpack/app-pages-browser.abc123.hot-update.js`, method: 'GET' }),
      { expectedOrigin: SERVER_ORIGIN },
    ),
    true,
  );
  assert.equal(
    isBenignMusicAbort(fakeRequest({ url: `${SERVER_ORIGIN}/_next/webpack-hmr`, method: 'GET' }), {
      expectedOrigin: SERVER_ORIGIN,
    }),
    true,
  );
});

test('lifecycle guard: navigation and teardown phases filter exact-origin aborts and re-arm stationary checks', () => {
  const { page, mainFrame, childFrame } = fakePage();
  const guard = createMusicAbortGuard(page, SERVER_ORIGIN);

  // Stationary before navigation: unrelated and /api/status aborts are retained.
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/unrelated` })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status` })), false);

  // Child iframe navigation does not relax main-frame stationary enforcement.
  page.emit('request', fakeRequest({ url: `${SERVER_ORIGIN}/embed`, navigation: true, frame: childFrame }));
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/unrelated` })), false);

  // Main-frame navigation starts: exact-origin GET/HEAD subresource aborts are filtered,
  // while cross-port, POST, net::ERR_FAILED, and the navigation request itself are still retained.
  const navReq = fakeRequest({ url: `${SERVER_ORIGIN}/app/chat?from=music`, navigation: true, frame: mainFrame });
  page.emit('request', navReq);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status`, frame: mainFrame })), true);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: 'http://localhost:9999/api/unrelated', method: 'HEAD' })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/v1/music/generations`, method: 'POST' })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status`, errorText: 'net::ERR_FAILED' })), false);
  assert.equal(guard.isBenignAbort(navReq), false);

  // Once domcontentloaded fires, the page is stationary again.
  page.emit('domcontentloaded');
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/unrelated` })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status` })), false);

  // Failed main-frame navigation clears navigating state so later stationary aborts are retained.
  const abortedNav = fakeRequest({ url: `${SERVER_ORIGIN}/app/music/create`, navigation: true, frame: mainFrame });
  page.emit('request', abortedNav);
  page.emit('requestfailed', abortedNav);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/unrelated` })), false);

  // Teardown phase filters exact-origin GET/HEAD aborts but still rejects cross-port, POST, and ERR_FAILED.
  guard.markTeardown();
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status` })), true);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: 'http://localhost:9999/api/unrelated', method: 'HEAD' })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/v1/music/generations`, method: 'POST' })), false);
  assert.equal(guard.isBenignAbort(fakeRequest({ url: `${SERVER_ORIGIN}/api/status`, errorText: 'net::ERR_FAILED' })), false);

  // Page close event also marks teardown on a fresh guard.
  const second = fakePage();
  const secondGuard = createMusicAbortGuard(second.page, PREVIEW_ORIGIN);
  assert.equal(secondGuard.isBenignAbort(fakeRequest({ url: `${PREVIEW_ORIGIN}/api/unrelated` })), false);
  second.page.emit('close');
  assert.equal(secondGuard.isBenignAbort(fakeRequest({ url: `${PREVIEW_ORIGIN}/api/unrelated` })), true);
});

test('music-preview and music-server specs both use the shared strict abort guard', () => {
  const previewSpec = readFileSync(new URL('../e2e/music-preview.spec.mjs', import.meta.url), 'utf8');
  const serverSpec = readFileSync(new URL('../e2e/music-server.spec.mjs', import.meta.url), 'utf8');

  for (const [name, source] of [['music-preview.spec.mjs', previewSpec], ['music-server.spec.mjs', serverSpec]]) {
    assert.match(source, /from '\.\/musicRequestGuard\.mjs'/, `${name} imports shared musicRequestGuard`);
    assert.match(source, /createMusicAbortGuard\(/, `${name} installs createMusicAbortGuard`);
    assert.doesNotMatch(source, /function isBenignNavigationAbort\(/, `${name} removes loose hostname-only helper`);
  }
});
