import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { adminListUserFactors, adminDeleteFactor } from '../lib/gotrueAdmin.js';
import { resolveMusicReference } from '../lib/musicReferenceLinks.js';
import { jsonRequest, readImage } from '../packages/adapters/social/common.js';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('Worker code never sets redirect to error (comments are fine)', () => {
    const offenders = [];
    for (const root of ['lib', 'packages', 'app/api']) {
        const files = readdirSync(new URL('../' + root, import.meta.url), { recursive: true });
        for (const file of files) {
            if (!/\.[cm]?[jt]sx?$/.test(file) || file.split('/').includes('node_modules')) continue;
            const path = root + '/' + file;
            const source = read(path);
            if (!source.includes('redirect')) continue;
            const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest);
            function visit(node) {
                if (ts.isPropertyAssignment(node) && node.name.text === 'redirect'
                    && ts.isStringLiteralLike(node.initializer) && node.initializer.text === 'error') {
                    offenders.push(path + ':' + (tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1));
                }
                ts.forEachChild(node, visit);
            }
            visit(tree);
        }
    }
    assert.deepEqual(offenders, []);
});

test('recovery, music and social refuse 3xx without following or parsing the target', async t => {
    const id = '11111111-1111-4111-8111-111111111111';
    const url = 'https://origin.invalid/';
    const cfg = { supabaseUrl: url, serviceRoleKey: 'fixture' };
    for (const status of [300, 301, 302, 303, 304, 307, 308, 399]) {
        const modes = [];
        const fetcher = async (_, init) => {
            modes.push(init.redirect);
            return new Response(null, { status, headers: { Location: 'https://other.invalid/' } });
        };
        const mock = t.mock.method(globalThis, 'fetch', fetcher);
        await assert.rejects(adminListUserFactors(id, cfg), /recovery_upstream_unavailable/);
        await assert.rejects(adminDeleteFactor(id, id, cfg), /recovery_upstream_unavailable/);
        mock.mock.restore();
        assert.deepEqual(await resolveMusicReference({ ok: true, provider: 'youtube', canonicalUrl: url },
            { fetchImpl: fetcher }), { ok: false, error: 'reference_upstream_unavailable' });
        await assert.rejects(jsonRequest(url, { redirect: 'follow' }, fetcher), new RegExp('provider_request_failed_' + status));
        await assert.rejects(readImage(url, 1024, fetcher), /unsupported_image/);
        assert.deepEqual(modes, Array(5).fill('manual'));
    }
});

test('workerd rejects error before sending and manual keeps credentials and body at origin', async () => {
    const { Miniflare, convertV4MiniflareOptions, Response: LocalResponse } = require('miniflare');
    const { config, error } = ts.parseConfigFileTextToJson('wrangler.jsonc', read('wrangler.jsonc'));
    assert.ifError(error);
    const seen = [];
    const mf = new Miniflare(convertV4MiniflareOptions({
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        modules: true,
        script: `${read('packages/adapters/social/common.js')}
            export default { async fetch() {
                const url = 'https://origin.invalid/';
                const init = { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: 'private' };
                let old, refused;
                try { await fetch(url + 'old', { ...init, redirect: 'error' }); }
                catch (e) { old = e.name; }
                const success = await jsonRequest(url + 'ok', init);
                try { await jsonRequest(url + 'redirect', init); }
                catch (e) { refused = e.message; }
                return Response.json({ old, success, refused });
            } };`,
        outboundService: async request => {
            seen.push([request.url, request.headers.get('authorization'), await request.text()]);
            return request.url.endsWith('/redirect')
                ? LocalResponse.redirect('https://origin.invalid/target', 307)
                : LocalResponse.json({ ok: true });
        },
    }));
    try {
        const response = await mf.dispatchFetch('https://worker.invalid/');
        assert.deepEqual(await response.json(), {
            old: 'TypeError', success: { ok: true }, refused: 'provider_request_failed_307',
        });
        assert.deepEqual(seen, ['ok', 'redirect'].map(path => ['https://origin.invalid/' + path, 'Bearer fixture', 'private']));
    } finally {
        await mf.dispose();
    }
});
