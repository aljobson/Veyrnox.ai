import { readFileSync } from 'node:fs';
import { mapAppLink } from '../apps/mobile/src/lib/appLinks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    appleAppSiteAssociation, androidAssetLinks, associationResponse,
    APPLE_TEAM_ID, ANDROID_SHA256_FINGERPRINTS, APP_LINK_PATHS,
} from '../lib/mobileAppLinks.js';
import { GET as aasa } from '../app/.well-known/apple-app-site-association/route.js';
import { GET as assetlinks } from '../app/.well-known/assetlinks.json/route.js';

const FP = Array.from({ length: 32 }, () => 'AB').join(':');

test('Android file fails closed until fingerprints are set', async () => {
    assert.match(APPLE_TEAM_ID, /^[A-Z0-9]{10}$/);
    assert.deepEqual(ANDROID_SHA256_FINGERPRINTS, []);
    const res = assetlinks();
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(aasa().status, 200);
});

test('rejects malformed values', () => {
    assert.equal(appleAppSiteAssociation('abc'), null);
    assert.equal(appleAppSiteAssociation('team123456'), null);
    assert.equal(androidAssetLinks(['AB:CD']), null);
    assert.equal(androidAssetLinks([FP, 'nope']), null);
});

test('apple file shape and paths', () => {
    const body = appleAppSiteAssociation('ABCDE12345');
    const d = body.applinks.details[0];
    assert.deepEqual(d.appIDs, ['ABCDE12345.ai.veyrnox.app']);
    assert.deepEqual(d.components.map((c) => c['/']), APP_LINK_PATHS);
    assert.deepEqual(APP_LINK_PATHS, [
        '/app/library', '/app/library/*', '/app/chat', '/app/chat/*', '/app/create', '/app/create/*',
        '/app/credits', '/app/account', '/app/publish', '/app/publish/*', '/app/video-agent',
        '/social-cinema/*', '/oauth/consent', '/social/review/*', '/social/team/invite/*',
        '/music/tracks/*', '/music/creators/*', '/listen/*',
        '/app/music', '/app/editor', '/app/oddlings',
    ]);
    assert.ok(d.components.some((c) => c['/'] === '/social/team/invite/*'));
    assert.deepEqual(body.webcredentials, { apps: ['ABCDE12345.ai.veyrnox.app'] });
});

test('android file shape', () => {
    const [entry] = androidAssetLinks([FP]);
    assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
    assert.equal(entry.target.package_name, 'ai.veyrnox.app');
    assert.deepEqual(entry.target.sha256_cert_fingerprints, [FP]);
});

test('configured response is json, cacheable, not a redirect', async () => {
    const res = associationResponse(appleAppSiteAssociation('ABCDE12345'));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/json');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
    assert.equal(res.headers.get('location'), null);
    assert.ok((await res.json()).applinks);
});

test('B4: every handled web route is covered by AASA and Android intent filters', () => {
    const config = JSON.parse(readFileSync(new URL('../apps/mobile/app.json', import.meta.url), 'utf8'));
    assert.ok(config.expo.ios.associatedDomains.includes('applinks:veyrnox.ai'));
    const source = readFileSync(new URL('../apps/mobile/src/lib/appLinks.ts', import.meta.url), 'utf8');
    const keys = name => [...source.match(new RegExp(String.raw`const ${name}[^=]*= \{([\s\S]*?)\n\};`))[1].matchAll(/^    ['"]?([a-z-]+)['"]?:/gm)].map(m => m[1]);
    const id = '11111111-1111-4111-8111-111111111111';
    const paths = [...keys('SECTIONS').map(s => `/app/${s}`), ...keys('PUBLISH_SECTIONS').map(s => `/app/publish/${s}`),
        `/app/library/${id}`, `/app/chat/${id}`, '/app/create/flux-1', `/social-cinema/title/${id}`,
        `/social-cinema/watch/${id}`, '/social-cinema/series/series-slug', '/social-cinema/pass',
        '/oauth/consent?authorization_id=abcdefgh', '/social/team/invite/abc.def', '/social/review/abc.def',
        `/music/tracks/${'a'.repeat(24)}`, '/music/creators/artist_one', `/listen/${'A'.repeat(43)}`];
    for (const path of paths) {
        assert.notEqual(mapAppLink(`https://veyrnox.ai${path}`), '/', path);
        const pathname = path.split('?')[0];
        assert.ok(APP_LINK_PATHS.some(p => p.endsWith('*') ? pathname.startsWith(p.slice(0, -1)) : pathname === p), `AASA: ${path}`);
        assert.ok(config.expo.android.intentFilters.some(filter => filter.autoVerify && filter.data.some(d =>
            d.scheme === 'https' && d.host === 'veyrnox.ai' && (d.path ? pathname === d.path : pathname.startsWith(d.pathPrefix)))), `Android: ${path}`);
    }
});

// The App Store custom product pages open the app on these three (ADR-0106 amendment).
test('store page links open Music, the Editor and Oddlings, and nothing below them is claimed', () => {
    const config = JSON.parse(readFileSync(new URL('../apps/mobile/app.json', import.meta.url), 'utf8'));
    const android = config.expo.android.intentFilters.flatMap(filter => filter.data);
    for (const [path, screen] of [['/app/music', '/music'], ['/app/editor', '/editor'], ['/app/oddlings', '/oddlings']]) {
        assert.equal(mapAppLink(`https://veyrnox.ai${path}`), screen);
        assert.ok(APP_LINK_PATHS.includes(path));
        assert.ok(!APP_LINK_PATHS.some(p => p.startsWith(`${path}/`)), `${path} must stay an exact path: the website has pages below it`);
        assert.ok(android.some(d => d.path === path), `Android: ${path}`);
        assert.ok(!android.some(d => d.pathPrefix && `${path}/below`.startsWith(d.pathPrefix)), `Android must not claim pages below ${path}`);
    }
});
