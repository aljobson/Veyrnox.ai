import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
const { GET, HEAD } = await import('../app/media/speech/[token]/route.js');
const { speechMediaUrl, resolveSpeechMediaToken } = await import('../lib/speechMediaUrl.js');
const { createMediaProxyToken } = await import('../lib/social/mediaProxyToken.js');

const FAL = 'f'.repeat(40);
const configure = () => Object.assign(process.env, { FAL_KEY: FAL, R2_ACCOUNT_ID: 'acct', R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'secret', R2_BUCKET: 'bucket' });
const segmentOf = url => new URL(url).pathname.split('/').pop();
const call = (fn, segment) => fn(new Request(`https://veyrnox.ai/media/speech/${segment}`), { params: Promise.resolve({ token: segment }) });

test('the link is on our host, ends in .m4a and carries no R2 address or key', async () => {
    const url = await speechMediaUrl('fal/job/clip.mp4', 'https://worker.test', FAL);
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://worker.test');
    assert.match(parsed.pathname, /^\/media\/speech\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.m4a$/);
    assert.equal(parsed.search, '');
    assert.doesNotMatch(url, /r2\.|cloudflarestorage|clip\.mp4/);
    assert.equal(await resolveSpeechMediaToken(segmentOf(url), FAL), 'fal/job/clip.mp4');
});

test('refuses forged, expired, wrong-key, suffixless and other-route tokens', async () => {
    const url = await speechMediaUrl('fal/a.mp4', 'https://worker.test', FAL);
    const segment = segmentOf(url);
    assert.equal(await resolveSpeechMediaToken(segment, 'g'.repeat(40)), null);
    assert.equal(await resolveSpeechMediaToken(segment.replace(/\.m4a$/, ''), FAL), null);
    const body = segment.slice(0, -'.m4a'.length);
    // Change the first character, which carries six real bits. The last base64url character of a 256-bit signature carries
    // only four, so flipping it can decode to the same bytes and the forged token would pass.
    assert.equal(await resolveSpeechMediaToken(`${body.startsWith('A') ? 'B' : 'A'}${body.slice(1)}.m4a`, FAL), null);
    const expired = segmentOf(await speechMediaUrl('fal/a.mp4', 'https://worker.test', FAL, { ttl: -5 }));
    assert.equal(await resolveSpeechMediaToken(expired, FAL), null);
    // A social-media token (a different secret) must not open this route.
    const social = await createMediaProxyToken({ r2Key: 'fal/a.mp4' }, FAL);
    assert.equal(await resolveSpeechMediaToken(`${social}.m4a`, FAL), null);
    assert.equal(await resolveSpeechMediaToken(undefined, FAL), null);
    assert.equal(await resolveSpeechMediaToken(segment, 'short'), null);
});

test('GET streams one object labelled audio/mp4, uncached; HEAD sends headers only', async () => {
    configure();
    const segment = segmentOf(await speechMediaUrl('fal/a.mp4', 'https://worker.test', FAL));
    const real = globalThis.fetch; const seen = [];
    globalThis.fetch = async (url, init) => { seen.push([String(url), init.method]); return new Response(init.method === 'HEAD' ? null : 'bytes', { status: 200, headers: { 'content-type': 'video/mp4', 'content-length': '5' } }); };
    try {
        const res = await call(GET, segment);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), 'audio/mp4');
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.equal(res.headers.get('content-length'), '5');
        assert.equal(await res.text(), 'bytes');
        const head = await call(HEAD, segment);
        assert.equal(head.status, 200); assert.equal(head.headers.get('content-type'), 'audio/mp4'); assert.equal(await head.text(), '');
        assert.deepEqual(seen.map(s => s[1]), ['GET', 'HEAD']);
        assert.ok(seen.every(s => s[0].endsWith('/bucket/fal/a.mp4')));
    } finally { globalThis.fetch = real; }
});

test('a bad token is 404 and never reaches storage; unset config is 503; a missing object is 404', async () => {
    configure();
    const real = globalThis.fetch; let reached = false;
    globalThis.fetch = async () => { reached = true; return new Response('x', { status: 200 }); };
    try {
        for (const bad of ['nope.m4a', 'a.b.m4a', 'x']) { const res = await call(GET, bad); assert.equal(res.status, 404); assert.deepEqual(await res.json(), { error: 'invalid_or_expired_token' }); }
        assert.equal(reached, false);
        const segment = segmentOf(await speechMediaUrl('fal/a.mp4', 'https://worker.test', FAL));
        globalThis.fetch = async () => new Response('', { status: 404 });
        assert.equal((await call(GET, segment)).status, 404);
        delete process.env.FAL_KEY;
        assert.equal((await call(GET, segment)).status, 503);
    } finally { globalThis.fetch = real; configure(); }
});
