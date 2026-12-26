// Our own MP4s must answer byte ranges: Apple's video player refuses
// a server that cannot (AVFoundation -11850 / -12939), so such a clip never
// plays in the iOS app or in Safari on iPhone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseRange, serveShowcase } from '../lib/showcaseVideo.js';
import { CREATIVE_FEATURE_EXAMPLES } from '../app/veyrnox/_lib/creativeFeatures.js';
import * as film from '../app/veyrnox/_lib/film.js';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';

const FILE = new Uint8Array(Array.from({ length: 100 }, (_, i) => i));
const assets = (calls = []) => ({
    async fetch(request) {
        calls.push(request);
        assert.equal(request.headers.get('Range'), null, 'the asset binding is asked for the whole file');
        if (new URL(request.url).pathname.endsWith('missing.mp4')) return new Response('nope', { status: 404 });
        return new Response(FILE, { status: 200, headers: { 'Content-Type': 'video/mp4', ETag: '"abc"', 'Cache-Control': 'public, max-age=0, must-revalidate' } });
    },
});
const FOLDERS = ['showcase', 'examples', 'film', 'motion-previews', 'studio-remixes', 'trends'];
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const get = (path, headers = {}, method = 'GET') => new Request(`https://veyrnox.ai${path}`, { method, headers });

test('parseRange reads a single bytes range', () => {
    assert.deepEqual(parseRange('bytes=0-1', 100), { start: 0, end: 1 });
    assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
    assert.deepEqual(parseRange('bytes=-5', 100), { start: 95, end: 99 });
    assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 });
    assert.equal(parseRange('bytes=100-', 100), 'unsatisfiable');
    assert.equal(parseRange('bytes=-0', 100), 'unsatisfiable');
    assert.equal(parseRange(null, 100), 'none');
    assert.equal(parseRange('bytes=0-1,5-6', 100), 'none');
    assert.equal(parseRange('items=0-1', 100), 'none');
    assert.equal(parseRange('bytes=5-2', 100), 'none');
    assert.equal(parseRange('bytes=-', 100), 'none');
});

for (const folder of FOLDERS) {
    test(`/${folder}: a ranged request for an MP4 gets 206 with exactly those bytes`, async () => {
        const res = await serveShowcase(get(`/${folder}/a.mp4`, { Range: 'bytes=0-1' }), { ASSETS: assets() });
        assert.equal(res.status, 206);
        assert.equal(res.headers.get('Content-Range'), 'bytes 0-1/100');
        assert.equal(res.headers.get('Content-Length'), '2');
        assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
        assert.equal(res.headers.get('Content-Type'), 'video/mp4');
        assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
        assert.match(res.headers.get('Strict-Transport-Security'), /max-age=63072000/);
        assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 1]);
    });

    test(`/${folder}: without a range the whole file is sent and ranges are advertised`, async () => {
        const res = await serveShowcase(get(`/${folder}/a.mp4`), { ASSETS: assets() });
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
        assert.equal(res.headers.get('Content-Length'), '100');
        assert.equal((await res.arrayBuffer()).byteLength, 100);
    });

    test(`/${folder}: HEAD has the headers and no body`, async () => {
        const res = await serveShowcase(get(`/${folder}/a.mp4`, { Range: 'bytes=10-19' }, 'HEAD'), { ASSETS: assets() });
        assert.equal(res.status, 206);
        assert.equal(res.headers.get('Content-Length'), '10');
        assert.equal(res.body, null);
    });

    test(`/${folder}: a range past the end gets 416; a stale If-Range gets the whole file`, async () => {
        const past = await serveShowcase(get(`/${folder}/a.mp4`, { Range: 'bytes=200-' }), { ASSETS: assets() });
        assert.equal(past.status, 416);
        assert.equal(past.headers.get('Content-Range'), 'bytes */100');
        const stale = await serveShowcase(get(`/${folder}/a.mp4`, { Range: 'bytes=0-1', 'If-Range': '"old"' }), { ASSETS: assets() });
        assert.equal(stale.status, 200);
        const fresh = await serveShowcase(get(`/${folder}/a.mp4`, { Range: 'bytes=0-1', 'If-Range': '"abc"' }), { ASSETS: assets() });
        assert.equal(fresh.status, 206);
    });

    test(`/${folder}: a missing file, a poster image and other paths pass through untouched`, async () => {
        assert.equal((await serveShowcase(get(`/${folder}/missing.mp4`, { Range: 'bytes=0-1' }), { ASSETS: assets() })).status, 404);
        const calls = [];
        const jpg = get(`/${folder}/a.jpg`);
        await serveShowcase(jpg, { ASSETS: assets(calls) });
        assert.equal(calls[0], jpg, 'a poster is handed to the binding as sent');
        assert.equal(await serveShowcase(get('/models'), { ASSETS: assets() }), null);
        for (const path of [`/${folder}x/a.mp4`, `/x/${folder}/a.mp4`, `/${folder}.mp4`]) {
            assert.equal(await serveShowcase(get(path), { ASSETS: assets() }), null, path);
        }
    });
}

test('wrangler sends only our MP4 folders and vision assets to the Worker first and worker.js serves them', () => {
    // Posters stay edge-served: a burst of them through the Worker answered 503.
    assert.deepEqual(parseJsonc(read('wrangler.jsonc')).assets.run_worker_first,
        ['/showcase/*.mp4', '/examples/*.mp4', '/film/*.mp4', '/motion-previews/*.mp4', '/studio-remixes/*.mp4', '/trends/*.mp4', '/editor-vision/*']);
    const worker = read('worker.js');
    assert.match(worker, /serveShowcase\(request, env\)/);
    assert.match(worker, /serveEditorVision\(request, env\)/);
});

test('every MP4 of our own in the catalogues is sent to the Worker and answers a range', async () => {
    const own = (url) => new URL(url, 'https://veyrnox.ai').hostname === 'veyrnox.ai';
    const web = Object.values(CREATIVE_FEATURE_EXAMPLES).map((e) => e.url);
    const mobile = read('apps/mobile/src/lib/creativeFeatures.ts').match(/https:\/\/[^'"\s]+\.mp4/g);
    const films = Object.values(film).map((f) => f?.video).filter(Boolean);
    // Every MP4 we ship, so a new folder cannot be forgotten.
    const shipped = execFileSync('git', ['ls-files', ':(glob)public/**/*.mp4'], { encoding: 'utf8', cwd: new URL('..', import.meta.url) }).trim().split('\n').map((file) => file.replace(/^public/, ''));
    const patterns = parseJsonc(read('wrangler.jsonc')).assets.run_worker_first
        .map((p) => new RegExp(`^${p.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`));
    for (const [source, urls] of Object.entries({ web, mobile, films, shipped })) {
        const paths = [...new Set(urls.filter((url) => /\.mp4$/i.test(url) && own(url)))].map((url) => new URL(url, 'https://veyrnox.ai').pathname);
        assert.ok(paths.length, `${source}: found no clip of our own, so this test checks nothing`);
        for (const path of paths) {
            assert.ok(patterns.some((p) => p.test(path)), `${source}: ${path} needs a run_worker_first pattern in wrangler.jsonc`);
            const res = await serveShowcase(get(path, { Range: 'bytes=0-1' }), { ASSETS: assets() });
            assert.equal(res?.status, 206, `${source}: ${path} must answer byte ranges (lib/showcaseVideo.js)`);
        }
    }
});
