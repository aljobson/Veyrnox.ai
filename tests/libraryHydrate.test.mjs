import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HYDRATE_TTL_MS, hydrateRows, hydrationLog, markHydrated, rowsToHydrate } from '../app/veyrnox/_lib/libraryRows.js';
import { mergeHydrated } from '../app/veyrnox/_lib/jobWindow.js';

// UAT 22 Dec INFO-8: each "Load more" re-fetched the state and signed link of every visible card. Signed links share a
// 120-a-minute account budget, so paging gave about 20 /asset 429s. Only new or stale rows are fetched now.
const rows = (n) => Array.from({ length: n }, (_, i) => ({ job_id: `job-${i}`, model_id: 'm', credits: 1, state: 'succeeded', has_asset: true, submitted_at: 1 }));

function gateway({ failAsset = () => false, missing = () => false } = {}) {
    const calls = { jobs: 0, asset: 0 };
    const fetchJson = async (path) => {
        const [, id, asset] = path.match(/^\/jobs\/([^/]+)(\/asset)?$/);
        if (asset) {
            calls.asset += 1;
            if (failAsset(id)) throw Object.assign(new Error('rate_limited'), { status: 429, code: 'rate_limited' });
            return { url: `https://r2.test/${id}`, mime_type: 'video/mp4', asset_expires_at: null };
        }
        calls.jobs += 1;
        if (missing(id)) throw Object.assign(new Error('not_found'), { status: 404 });
        return { job_id: id, state: 'succeeded', has_asset: true };
    };
    return { calls, deps: { fetchJson, isNotFound: (e) => e?.status === 404 } };
}

// What the Library effect does on each pass: hydrate the window, merge, then log what it kept.
async function pass(state, visible, deps, now) {
    const { results, done } = await hydrateRows(state.rows.slice(0, visible), state.log, { ...deps, now });
    state.rows = mergeHydrated(state.rows, results);
    markHydrated(state.log, done, now);
}

test('growing the window 12 -> 24 -> 48 over 60 rows fetches 48 links, not 84', async () => {
    const g = gateway();
    const state = { rows: rows(60), log: hydrationLog('user-1') };
    const now = 1_000_000;
    for (const visible of [12, 24, 48]) await pass(state, visible, g.deps, now);
    assert.equal(g.calls.asset, 48, 'one link per card shown');
    assert.equal(g.calls.jobs, 48);
    assert.ok(state.rows.slice(0, 48).every((r) => r.asset_url === `https://r2.test/${r.job_id}`));
    assert.ok(state.rows.slice(48).every((r) => r.asset_url === undefined), 'rows outside the window are not fetched');
    // The same window again (the list going live, say) fetches nothing.
    await pass(state, 48, g.deps, now + 1000);
    assert.equal(g.calls.asset, 48);
});

test('a row is fetched again once its last fetch is 10 minutes old', async () => {
    const g = gateway();
    const state = { rows: rows(12), log: hydrationLog('user-1') };
    await pass(state, 12, g.deps, 0);
    await pass(state, 12, g.deps, HYDRATE_TTL_MS - 1);
    assert.equal(g.calls.asset, 12);
    await pass(state, 12, g.deps, HYDRATE_TTL_MS);
    assert.equal(g.calls.asset, 24);
});

test('another account starts a new log, so its rows are all fetched', async () => {
    const g = gateway();
    const state = { rows: rows(12), log: hydrationLog('user-1') };
    await pass(state, 12, g.deps, 0);
    state.log = hydrationLog('user-2');
    await pass(state, 12, g.deps, 1);
    assert.equal(g.calls.asset, 24);
});

test('a failed link, a cancelled pass or a row that lost its link is fetched again; a 404 is not', async () => {
    const g = gateway({ failAsset: (id) => id === 'job-1', missing: (id) => id === 'job-2' });
    const state = { rows: rows(4), log: hydrationLog('user-1') };
    await pass(state, 4, g.deps, 0);
    assert.equal(g.calls.asset, 3, 'job-2 is not found, so no link is asked for');
    assert.deepEqual(rowsToHydrate(state.rows, state.log, 1).map((r) => r.job_id), ['job-1'], 'the 429 row is retried');
    // A pass whose results were dropped (the effect was cancelled) logs nothing.
    const cancelled = hydrationLog('user-1');
    await hydrateRows(rows(2), cancelled, { ...g.deps, now: 0 });
    assert.equal(rowsToHydrate(rows(2), cancelled, 1).length, 2);
    // The account list replaces a row with a link-less copy: it is fetched again.
    const replaced = state.rows.map((r) => (r.job_id === 'job-0' ? { ...r, asset_url: undefined } : r));
    assert.deepEqual(rowsToHydrate(replaced, state.log, 1).map((r) => r.job_id), ['job-0', 'job-1']);
});

test('the Library page hydrates through the log and resets it per account', () => {
    const page = readFileSync(new URL('../app/veyrnox/app/library/page.js', import.meta.url), 'utf8');
    assert.match(page, /if \(hydratedRef\.current\.actor !== actor\) hydratedRef\.current = hydrationLog\(actor\);/);
    assert.match(page, /await hydrateRows\(window_, log, \{/);
    assert.match(page, /if \(!cancelled && results\.length\) \{\s*setRows\(\(prev\) => mergeHydrated\(prev, results\)\);\s*markHydrated\(log, done, now\);/);
    assert.doesNotMatch(page, /gatewayFetch\(`\/jobs\/\$\{h\.job_id\}\/asset`\)/, 'no whole-window link fetch left in the page');
});

test('the Library hydration helpers stay inside the bounded Vey knowledge walk', async () => {
    // A separate helper module took one of the route walk's 128 module slots and pushed SmartCutFeedback out of the
    // Library's Vey knowledge. The helpers live in libraryRows.js, which the page already imports.
    const page = readFileSync(new URL('../app/veyrnox/app/library/page.js', import.meta.url), 'utf8');
    assert.doesNotMatch(page, /libraryHydrate/);
    const { AUTO_PRODUCT_INVENTORY } = await import('../lib/generatedProductInventory.js');
    const library = AUTO_PRODUCT_INVENTORY.find((entry) => entry.route === '/app/library');
    assert.ok(library.controls.includes('Was this Smart Cut helpful?'), 'Smart Cut feedback is part of the Library knowledge');
});

test('Smart Cut feedback stays inside the bounded /app/library route walk (Security L-1)', async () => {
    // The walk stops at 128 modules. An extra import ahead of it pushed SmartCutFeedback.js out once and Vey silently
    // lost its copy; a new Library import that does it again fails here instead.
    const { collectRouteSources } = await import('../scripts/lib/vey-knowledge-source.mjs');
    const productRoot = path.resolve(fileURLToPath(new URL('../app', import.meta.url)));
    const modules = await collectRouteSources(path.join(productRoot, 'veyrnox/app/library/page.js'), productRoot);
    const files = modules.map(({ file }) => path.relative(productRoot, file).split(path.sep).join('/'));
    assert.ok(files.includes('veyrnox/_components/SmartCutFeedback.js'), 'SmartCutFeedback.js is in the Library route walk');

    const { AUTO_PRODUCT_INVENTORY } = await import('../lib/generatedProductInventory.js');
    const library = AUTO_PRODUCT_INVENTORY.find((entry) => entry.route === '/app/library');
    for (const copy of [
        'Was this Smart Cut helpful?',
        'What worked or should change? Don’t include sensitive information.',
        'Thanks. Your feedback was saved.',
        'Used to improve Smart Cut. Optional; not sent to AI providers or used to train models. Don’t include sensitive information. We cannot reply to this feedback.',
        'Feedback was not saved. Try again.',
    ]) assert.ok([...library.controls, ...library.descriptions].includes(copy), `Library knowledge keeps: ${copy}`);
});
