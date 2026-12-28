import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readyTemplateCatalog } from '../app/veyrnox/_lib/templateCatalogReady.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
function config(value, extras = {}) {
  const source = read('e2e/authenticated-fixtures.config.mjs').replace(/import[^;]+;/, '').replace('export default', 'return');
  return new Function('process', 'defineConfig', 'devices', source)({ env: { QA_FIXTURE_BASE_URL: value, ...extras } }, value => value, { 'Desktop Chrome': {} });
}

test('synthetic feature config accepts only exact loopback HTTP origins with no real storage state', () => {
  for (const value of ['http://127.0.0.1:3100', 'http://localhost:3100/', 'http://[::1]:3100']) assert.ok(config(value).use.baseURL);
  for (const value of ['https://veyrnox.ai', 'https://staging.example', 'http://localhost.evil.test', 'http://127.0.0.2:3100', 'http://user@localhost:3100', 'http://localhost:3100/path', 'http://localhost:3100?query=1', 'http://localhost:3100#fragment', 'file:///tmp/site', 'http://%6cocalhost:3100', 'http://127.1:3100', 'http://localhost:3100\\@evil.test']) assert.throws(() => config(value), /loopback/);
  assert.throws(() => config('http://localhost:3100', { QA_STORAGE_STATE: '/not-a-real-session.json' }), /storage state/);
  assert.deepEqual(config('http://localhost:3100').projects.map(project => project.name), ['synthetic-desktop', 'synthetic-mobile']);
});

test('staging account smoke excludes synthetic fixture specs and preserves its production refusal', () => {
  assert.match(read('e2e/playwright.config.mjs'), /testIgnore:\s*'authenticated-\*\.spec\.mjs'/);
  assert.match(read('e2e/env.mjs'), /refusing to run against production/);
  assert.match(config('http://localhost:3100').testMatch, /authenticated-\*/);
});

async function installedRouting(controls = {}) {
  const source = read('e2e/fixtures/authenticated-product.mjs').split('export async function installProductFixtures')[1];
  const factory = new Function('base', 'publicFiles', 'PAGE_TEMPLATES', 'templateMatches', 'installed', 'SYNTHETIC_USER', 'SYNTHETIC_MODELS', 'SESSION_KEY', 'COMPLETED_TOUR_IDS', 'SYNTHETIC_READY_TEMPLATE_CATALOG', `return async function installProductFixtures${source}`);
  const install = factory({}, new Set(['/favicon.ico']), [{ route: '/app/create' }, { route: '/app/publish/queues' }], (template, path) => template === path, new WeakMap(), { id: 'synthetic' }, [], 'synthetic-session', ['create', 'page:publish/queues'], readyTemplateCatalog());
  let handler, fulfilled, fixture;
  const events = [], initScripts = [], pages = [], listeners = new Map();
  const context = {
    on: (event, callback) => listeners.set(event, callback),
    off: (event, callback) => { if (listeners.get(event) === callback) listeners.delete(event); },
    addInitScript: async (callback, value) => { initScripts.push({ callback, value }); }, route: async (_, callback) => { handler = callback; },
    pages: () => pages.filter(page => !page.isClosed()),
    unrouteAll: async options => { assert.deepEqual(options, { behavior: 'wait' }); assert.equal(context.pages().length, 0); events.push('unroute'); await controls.unroute?.(fixture); },
  };
  const makePage = name => {
    let closed = false;
    const page = { on() {}, addLocatorHandler: async () => controls.prepare?.(name, context), locator: () => ({}), context: () => context,
      isClosed: () => closed, close: async options => { assert.equal(options.runBeforeUnload, false); events.push(`close:${name}`); await controls.close?.(name); closed = true; events.push(`closed:${name}`); } };
    pages.push(page); return page;
  };
  context.addPage = name => { const replacement = makePage(name); listeners.get('page')?.(replacement); return replacement; };
  const page = makePage('initial');
  fixture = await install(page, { origin: 'http://localhost:3100' });
  const request = async (url, method = 'GET', status = 200, body = null, callbacks = {}) => {
    let disposition;
    await handler({ request: () => ({ url: () => url, method: () => method, postDataJSON: () => body, headers: () => ({}) }), abort: async () => { disposition = 'abort'; }, continue: async () => { disposition = 'continue'; }, fetch: async options => { assert.equal(options.maxRedirects, 0); assert.equal(options.maxRetries, 0); await callbacks.fetch?.(); return { status: () => status }; }, fulfill: async response => { await callbacks.fulfill?.(); fulfilled = response; disposition = 'fulfill'; } });
    return disposition;
  };
  return { fixture, request, response: () => fulfilled, context, page, events, initScripts };
}

async function runInitScripts(harness) {
  const values = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  } });
  try { for (const script of harness.initScripts) await script.callback(script.value); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
  return values;
}

test('authenticated fixtures pre-record declined privacy and completed tours before hydration', async () => {
  const standard = await installedRouting();
  const stored = await runInitScripts(standard);
  assert.deepEqual(JSON.parse(stored.get('veyrnox_analytics_preference_v1')), { version: 1, analytics: false, replay: false });
  assert.deepEqual(JSON.parse(stored.get('veyrnox_feature_tours_v1:synthetic')), ['create', 'page:publish/queues']);
});

function safetyTeardown(harness, use = async () => {}, audits = []) {
  const source = read('e2e/fixtures/authenticated-product.mjs');
  const match = source.match(/syntheticSafety: \[(async \(\{ page \}, runTest\) => \{[^]*?)\n  \}, \{ auto: true \}\]/);
  assert.ok(match, 'exercise the actual auto-fixture teardown, not a parallel cleanup implementation');
  const installed = new WeakMap([[harness.page, harness.fixture]]);
  const expect = (actual, message) => ({ toEqual(expected) { audits.push(message); assert.deepEqual(actual, expected, message); } });
  const run = new Function('installed', 'expect', `return (${match[1]}\n});`)(installed, expect);
  return run({ page: harness.page }, use);
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

test('actual auto-fixture closes pages then drains delayed fetch/fulfill before API-context disposal', async () => {
  const gate = deferred();
  const harness = await installedRouting();
  let disposed = false, ended = false;
  const request = harness.request('http://localhost:3100/app/create', 'GET', 200, null, {
    fetch: async () => { harness.events.push('fetch'); await gate.promise; },
    fulfill: async () => { assert.equal(disposed, false, 'the response UID must still belong to a live request context'); harness.events.push('fulfill'); },
  });
  await tick();
  const teardown = safetyTeardown(harness).then(() => { ended = true; });
  await tick();
  assert.equal(ended, false, 'teardown must wait for the delayed request');
  assert.equal(harness.context.pages().length, 0, 'guard remains installed while all pages close');
  gate.resolve(); await request; await teardown;
  disposed = true; harness.events.push('dispose');
  assert.deepEqual(harness.events, ['fetch', 'close:initial', 'closed:initial', 'fulfill', 'unroute', 'dispose']);
});

test('unknown external requests during page close stay blocked and fail the final safety audit', async () => {
  let harness;
  harness = await installedRouting({ close: async () => { assert.equal(await harness.request('https://provider.invalid/new-job', 'POST'), 'abort'); } });
  await assert.rejects(safetyTeardown(harness), /Every product\/auth API/);
  assert.equal(harness.fixture.unhandled.length, 1);
  assert.ok(harness.events.includes('unroute'));
});

test('delayed route exceptions are rethrown, recorded and cannot turn a drained test green', async () => {
  const gate = deferred();
  const harness = await installedRouting();
  const request = harness.request('http://localhost:3100/app/create', 'GET', 200, null, { fetch: async () => { await gate.promise; throw new Error('Synthetic late route failure'); } }).catch(error => error);
  await tick();
  const teardown = safetyTeardown(harness).catch(error => error);
  await tick(); gate.resolve();
  assert.match((await request).message, /Synthetic late route failure/);
  const error = await teardown;
  assert.ok(error instanceof Error, 'a callback failure after test assertions remains a failure');
  assert.deepEqual(harness.fixture.errors, ['Synthetic late route failure']);
  assert.ok(harness.events.includes('unroute'));
});

test('replacement-page preparations and pages created while draining are closed before removing guards', async () => {
  const gate = deferred(); let spawned = false;
  const harness = await installedRouting({ prepare: async (name, context) => {
    if (name !== 'replacement') return;
    await gate.promise;
    if (!spawned) { spawned = true; context.addPage('late'); }
  } });
  harness.context.addPage('replacement');
  let ended = false;
  const teardown = safetyTeardown(harness).then(() => { ended = true; });
  await tick(); assert.equal(ended, false); gate.resolve(); await teardown;
  assert.equal(harness.context.pages().length, 0);
  assert.ok(harness.events.indexOf('closed:late') < harness.events.indexOf('unroute'));
});

test('test-body failures still run owned page closure, route drain and both final audits', async () => {
  const harness = await installedRouting(); const audits = [];
  await assert.rejects(safetyTeardown(harness, async () => { throw new Error('Synthetic assertion failure'); }, audits), /Synthetic assertion failure/);
  assert.ok(harness.events.includes('unroute'));
  assert.equal(audits.length, 2);
});

test('drain rejection does not skip the final safety audits or get swallowed', async () => {
  const harness = await installedRouting({ unroute: async () => { throw new Error('Synthetic drain failed'); } });
  const audits = [];
  await assert.rejects(safetyTeardown(harness, undefined, audits), /Synthetic drain failed/);
  assert.equal(audits.length, 2);
});

test('errors arriving during the final route drain fail after teardown, not before observation', async () => {
  const harness = await installedRouting({ unroute: async fixture => { await tick(); fixture.errors.push('Synthetic late runtime error'); } });
  await assert.rejects(safetyTeardown(harness), /No browser runtime errors/);
});

test('actual fixture routing aborts and fails unknown external writes and API/auth reads', async () => {
  const { fixture, request } = await installedRouting();
  for (const [url, method] of [['https://provider.invalid/queue', 'POST'], ['https://auth.invalid/auth/v1/user', 'GET'], ['https://billing.invalid/api/status', 'GET']]) {
    assert.equal(await request(url, method), 'abort');
  }
  assert.equal(fixture.unhandled.length, 3);
  assert.equal(fixture.blocked.length, 3);
});

test('actual fixture routing permits only owned pages/static reads and protects signed-out account data', async () => {
  const { fixture, request, response } = await installedRouting();
  assert.equal(await request('http://localhost:3100/app/create'), 'fulfill');
  assert.equal(await request('http://localhost:3100/favicon.ico'), 'fulfill');
  assert.equal(await request('http://localhost:3100/private-media/redirect'), 'abort');
  assert.equal(await request('http://localhost:3100/app/create', 'POST'), 'abort');
  fixture.state.user = null;
  assert.equal(await request('http://localhost:3100/api/v1/account'), 'fulfill');
  assert.equal(response().status, 401);
  assert.equal(await request('http://localhost:3100/api/v1/balance'), 'fulfill');
  assert.equal(response().status, 401);
  assert.equal(fixture.unhandled.length, 2);
});

test('actual fixture explicitly returns a claimed daily check-in without opening the reward prompt', async () => {
  const { fixture, request, response } = await installedRouting();
  assert.equal(await request('http://localhost:3100/api/v1/checkin'), 'fulfill');
  assert.deepEqual(JSON.parse(response().body), {
    ok: true,
    claimed_today: true,
    streak: 3,
    next_day: 4,
    next_credits: 4,
    rewards: [1, 2, 3, 4, 5, 5],
  });
  assert.equal(fixture.unhandled.length, 0);
  fixture.state.user = null;
  assert.equal(await request('http://localhost:3100/api/v1/checkin'), 'fulfill');
  assert.equal(response().status, 401);
});

test('actual fixture serves the unified ready catalogue and fail-closed live indexes', async () => {
  const { fixture, request, response } = await installedRouting();
  assert.equal(await request('http://localhost:3100/api/template-catalog/ready'), 'fulfill');
  const ready = JSON.parse(response().body);
  assert.deepEqual(Object.keys(ready), ['kling', 'seedance', 'suno']);
  assert.ok(ready.kling.length > 0);
  assert.ok(ready.suno.length > 0);
  assert.equal(await request('http://localhost:3100/api/template-catalog?provider=seedance&page=1&page_size=50'), 'fulfill');
  assert.deepEqual(JSON.parse(response().body), { provider: 'seedance', page: 1, pageSize: 50, total: 0, templates: [] });
  assert.equal(fixture.unhandled.length, 0);
});

test('actual fixture routing never follows redirects from owned pages or static assets', async () => {
  const { fixture, request } = await installedRouting();
  assert.equal(await request('http://localhost:3100/app/create', 'GET', 307), 'abort');
  assert.equal(await request('http://localhost:3100/favicon.ico', 'GET', 302), 'abort');
  assert.equal(fixture.unhandled.length, 2);
});

test('built local public auth settings are synthetic while all other auth calls remain explicit', async () => {
  const { fixture, request, response } = await installedRouting();
  assert.equal(await request('http://127.0.0.1:54321/auth/v1/settings'), 'fulfill');
  assert.deepEqual(JSON.parse(response().body), { passkeys_enabled: false, external: {} });
  assert.equal(response().headers['access-control-allow-origin'], 'http://localhost:3100');
  assert.equal(await request('http://127.0.0.1:54321/auth/v1/settings', 'OPTIONS'), 'fulfill');
  assert.equal(await request('http://127.0.0.1:54321/auth/v1/settings', 'POST'), 'abort');
  assert.equal(await request('http://127.0.0.1:54321/auth/v1/user'), 'abort');
  assert.equal(await request('https://auth.invalid/auth/v1/settings'), 'abort');
  assert.equal(fixture.unhandled.length, 3);
});

test('the default session fixture permits only POST refresh and fails unexpected authentication mutations', async () => {
  const { fixture, request, response } = await installedRouting();
  const url = 'http://localhost:3100/api/auth/session';
  assert.equal(await request(url, 'POST', 200, { action: 'refresh' }), 'fulfill');
  for (const [method, body] of [['GET', null], ['POST', null], ['POST', { action: 'clear' }], ['POST', { action: 'establish' }], ['PUT', { action: 'refresh' }]]) {
    assert.equal(await request(url, method, 200, body), 'abort');
  }
  assert.equal(fixture.unhandled.length, 5);
  fixture.state.user = null;
  assert.equal(await request(url, 'POST', 200, { action: 'refresh' }), 'fulfill');
  assert.equal(response().status, 401);
});

test('actual fixture fulfills only synthetic analytics config and versioned scripts without a proxy or network request', async () => {
  const { fixture, request, response } = await installedRouting();
  const scriptPaths = ['/ingest/array/phc_synthetic_privacy_qa/config.js',
    '/ingest/static/1.444.4/exception-autocapture.js',
    '/ingest/static/1.445.1/exception-autocapture.js',
    '/ingest/static/exception-autocapture.js',
     '/ingest/static/1.467.8/web-vitals-with-attribution.js',
     '/ingest/static/web-vitals-with-attribution.js'];
  for (const path of [...scriptPaths, '/ingest/array/phc_synthetic_privacy_qa/config']) {
    assert.equal(await request(`http://localhost:3100${path}`, 'GET', 200, null, {
      fetch() { assert.fail('SDK fixtures must never call the ingest proxy or network'); },
    }), 'fulfill');
    if (scriptPaths.includes(path)) {
      assert.equal(response().contentType, 'application/javascript');
      assert.equal(response().body, '');
    } else assert.deepEqual(JSON.parse(response().body), { featureFlags: {}, featureFlagPayloads: {}, sessionRecording: false });
  }
  assert.equal(fixture.unhandled.length, 0);
  assert.equal(fixture.requests.length, 0, 'analytics fixtures are not product API writes');
  assert.equal(fixture.analyticsRequests.length, scriptPaths.length + 1, 'synthetic analytics handling remains separately observable');
});

test('actual fixture captures known analytics transport locally while preserving unknown-path/method and origin refusals', async () => {
  const { fixture, request, response } = await installedRouting();
  for (const path of ['/ingest/e/', '/ingest/i/v0/e/', '/ingest/batch/']) {
    assert.equal(await request(`http://localhost:3100${path}`, 'POST', 200, { event: 'synthetic-event' }, {
      fetch() { assert.fail('No analytics payload may leave the fixture'); },
    }), 'fulfill');
    assert.deepEqual(JSON.parse(response().body), { status: 1 });
  }
  assert.equal(fixture.analyticsRequests.length, 3);
  for (const [url, method] of [
    ['http://localhost:3100/ingest/array/phc_real_project/config', 'GET'],
    ['http://localhost:3100/ingest/static/unknown.js', 'GET'],
     ['http://localhost:3100/ingest/static/latest/web-vitals-with-attribution.js', 'GET'],
     ['http://localhost:3100/ingest/static/web-vitals-with-attribution.js', 'POST'],
    ['http://localhost:3100/ingest/static/latest/exception-autocapture.js', 'GET'],
    ['http://localhost:3100/ingest/static/1.445.1/other.js', 'GET'],
    ['http://localhost:3100/ingest/array/phc_synthetic_privacy_qa/config', 'POST'],
    ['http://localhost:3100/ingest/e/', 'GET'],
    ['http://localhost:3100/ingest/i/v0/e/', 'PUT'],
    ['http://localhost:3100/ingest/unknown', 'POST'],
    ['https://eu.i.posthog.com/ingest/e/', 'POST'],
    ['http://localhost:3100/api/v1/generations', 'POST'],
    ['http://localhost:3100/api/auth/session', 'POST'],
  ]) assert.equal(await request(url, method), 'abort');
  assert.equal(fixture.unhandled.length, 13);
  assert.equal(fixture.blocked.length, 1, 'even known analytics endpoints on a vendor origin are refused');
  assert.equal(fixture.analyticsRequests.length, 3, 'refused transports do not enter the synthetic analytics acceptance list');
});
