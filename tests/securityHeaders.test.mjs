/** Pins the shared CSP allowlists and global response hardening. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {LOCAL_SPEECH_WORKER_URL,localSpeechWorkerPolicy} from '../app/veyrnox/_lib/localSpeechAssets.mjs';
import {EDITOR_VISION_PATH,editorVisionWorkerPolicy} from '../app/veyrnox/_lib/editorVisionRuntime.mjs';
import { DICTATION_ROUTES } from '../lib/dictationRoutes.mjs';
process.env.APP_ENV = 'production';
const { default: nextConfig } = await import('../next.config.mjs');

const SUPABASE_HOST = 'https://xdxdzmsztyzbnzeforxx.supabase.co';
const TURNSTILE_HOST = 'https://challenges.cloudflare.com';
const YOUTUBE_PLAYER_HOST = 'https://www.youtube-nocookie.com';
const YOUTUBE_IMAGE_HOST = 'https://i.ytimg.com';
const SOUNDCLOUD_PLAYER_HOST = 'https://w.soundcloud.com';
const SOUNDCLOUD_IMAGE_HOST = 'https://i1.sndcdn.com';
const LIPSYNC_REFERENCE_MEDIA_HOST = 'https://cdn.lipsync.video';
const R2_MEDIA_HOSTS = [
    'https://fb18d9f7052afbea5a5e0eae69948af2.r2.cloudflarestorage.com',
    'https://fb18d9f7052afbea5a5e0eae69948af2.eu.r2.cloudflarestorage.com',
];
const CRUN_TEMPLATE_MEDIA_HOSTS = [
    'https://s15-kling.klingai.com',
    'https://v15-kling.klingai.com',
    'https://d21-kling.klingai.com',
    'https://cdn.crun.ai',
    'https://scene.cf.vidu.studio',
    'https://scene.vidu.zone',
    'https://image01.cf.vidu.studio',
    'https://image01.vidu.zone',
];
const MIN_HSTS_AGE = 63072000;

async function headerMap() {
    const groups = await nextConfig.headers();
    assert.equal(groups.length, 9 + DICTATION_ROUTES.length, 'global hardening, four recording microphone policies, one per dictation page, the Photo Studio camera policy, API CSP and the two exact inference Workers are separate');
    assert.equal(groups.find(g => g.source === '/:path*').source, '/:path*');
    assert.equal(groups.find(g => g.source === '/app/editor/:path*').source, '/app/editor/:path*');
    assert.equal(groups.find(g => g.source === '/app/photo-studio/:path*').source, '/app/photo-studio/:path*'); // ADR-0338 S2b: the only route that may use the camera
    assert.equal(groups.find(g => g.source === '/app/music/studio/:path*').source, '/app/music/studio/:path*');
    assert.equal(groups.find(g => g.source === '/api/:path*').source, '/api/:path*');
    assert.equal(groups.find(g => g.source === LOCAL_SPEECH_WORKER_URL).source,LOCAL_SPEECH_WORKER_URL);
    assert.deepEqual(groups.find(g => g.source === LOCAL_SPEECH_WORKER_URL).headers,[{key:'Content-Security-Policy',value:localSpeechWorkerPolicy('https://veyrnox.ai')}]);
    assert.equal(groups.find(g => g.source === `${EDITOR_VISION_PATH}/worker.mjs`).source,`${EDITOR_VISION_PATH}/worker.mjs`);
    assert.deepEqual(groups.find(g => g.source === `${EDITOR_VISION_PATH}/worker.mjs`).headers,[{key:'Content-Security-Policy',value:editorVisionWorkerPolicy('https://veyrnox.ai')}]);
    return new Map([groups.find(g => g.source === '/:path*'), groups.find(g => g.source === '/api/:path*')].flatMap(group => group.headers).map((h) => [h.key.toLowerCase(), h.value]));
}

function directives(csp) {
    return new Map(csp.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
        const [name, ...values] = d.split(/\s+/);
        return [name, values];
    }));
}

test('the CSP keeps every directive the threat model relies on', async () => {
    const csp = (await headerMap()).get('content-security-policy');
    assert.ok(csp, 'Content-Security-Policy header is missing');
    const d = directives(csp);

    assert.deepEqual(d.get('default-src'), ["'self'"]);
    assert.deepEqual(d.get('frame-ancestors'), ["'none'"]);
    assert.deepEqual(d.get('object-src'), ["'none'"]);
    assert.deepEqual(d.get('base-uri'), ["'self'"]);
    assert.deepEqual(d.get('form-action'), ["'self'"]);
});

test("no 'unsafe-eval' outside next dev, and no wildcard script source", async () => {
    // NODE_ENV is not 'development' under the test runner, so this is the
    // policy production ships. 'unsafe-eval' was dropped deliberately.
    const csp = (await headerMap()).get('content-security-policy');
    const scriptSrc = directives(csp).get('script-src');
    assert.ok(scriptSrc, 'script-src is missing');
    assert.ok(!scriptSrc.includes("'unsafe-inline'"), 'static API policy must not allow inline scripts');
    assert.ok(!scriptSrc.includes("'unsafe-eval'"), "production script-src must not allow 'unsafe-eval'");
    // Turnstile is the one remote script origin, admitted by ADR-0026. Any
    // other remote origin needs its own ADR before this list changes.
    const remote = scriptSrc.filter((s) => s === '*' || s.startsWith('http'));
    assert.deepEqual(remote, [TURNSTILE_HOST],
        `script-src may name only Turnstile as a remote origin: ${scriptSrc.join(' ')}`);
});

test('frame-src admits Turnstile and the documented media players, nothing else', async () => {
    // Without frame-src, frames fall back to default-src 'self' and the
    // widget's challenge iframe is blocked. The Stream player host is the
    // ADR-0059 admits Stream for owned titles. ADR-0098 admits YouTube's
    // privacy-enhanced player for free curated titles; ADR-0335 admits only
    // SoundCloud's official widget for Music references. This must stay narrow.
    const csp = (await headerMap()).get('content-security-policy');
    assert.deepEqual(directives(csp).get('frame-src'), [TURNSTILE_HOST, 'https://*.cloudflarestream.com', YOUTUBE_PLAYER_HOST, SOUNDCLOUD_PLAYER_HOST]);
});

test('img-src admits only owned storage and the documented artwork/reference hosts', async () => {
    const csp = (await headerMap()).get('content-security-policy');
    const imageSrc = directives(csp).get('img-src');
    assert.ok(imageSrc.some((source) => source === YOUTUBE_IMAGE_HOST));
    assert.deepEqual(imageSrc.filter((source) => source.startsWith('http') && !R2_MEDIA_HOSTS.includes(source)), [YOUTUBE_IMAGE_HOST, SOUNDCLOUD_IMAGE_HOST, LIPSYNC_REFERENCE_MEDIA_HOST, ...CRUN_TEMPLATE_MEDIA_HOSTS]);
    assert.deepEqual(directives(csp).get('media-src').filter((source) => source.startsWith('http') && !R2_MEDIA_HOSTS.includes(source)), [LIPSYNC_REFERENCE_MEDIA_HOST, ...CRUN_TEMPLATE_MEDIA_HOSTS]);
});

test('connect-src permits only our backends and the exact Stream upload hosts (ADR-0052)', async () => {
    // Widening this is how an exfiltration path or a new vendor arrives.
    // CLAUDE.md: "Adding a host means an ADR." R2 is ADR-0028 (start-image upload).
    const csp = (await headerMap()).get('content-security-policy');
    assert.deepEqual(directives(csp).get('connect-src'), ["'self'", SUPABASE_HOST,
        'https://fb18d9f7052afbea5a5e0eae69948af2.r2.cloudflarestorage.com',
        'https://fb18d9f7052afbea5a5e0eae69948af2.eu.r2.cloudflarestorage.com',
        'https://upload.videodelivery.net', 'https://upload.cloudflarestream.com']);
});

test('HSTS is preload-eligible and never lowered', async () => {
    const hsts = (await headerMap()).get('strict-transport-security');
    assert.ok(hsts, 'Strict-Transport-Security header is missing');
    const age = Number(/max-age=(\d+)/.exec(hsts)?.[1]);
    assert.ok(age >= MIN_HSTS_AGE, `max-age ${age} is below the required ${MIN_HSTS_AGE}`);
    assert.match(hsts, /includeSubDomains/);
    assert.match(hsts, /preload/);
});

test('the remaining hardening headers are all present', async () => {
    const h = await headerMap();
    assert.equal(h.get('x-frame-options'), 'DENY');
    assert.equal(h.get('x-content-type-options'), 'nosniff');
    assert.equal(h.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.match(h.get('permissions-policy') ?? '', /camera=\(\)/);
});

test('microphone access remains denied globally and is allowed only for editing workspaces', async () => {
    const groups = await nextConfig.headers();
    const globalPolicy = groups.find((group) => group.source === '/:path*')?.headers
        .find((header) => header.key === 'Permissions-Policy')?.value;
    const editorPolicy = groups.find((group) => group.source === '/app/editor/:path*')?.headers
        .find((header) => header.key === 'Permissions-Policy')?.value;
    const musicPolicy = groups.find((group) => group.source === '/app/music/studio/:path*')?.headers
        .find((header) => header.key === 'Permissions-Policy')?.value;
    assert.equal(globalPolicy, 'camera=(), microphone=(), geolocation=()');
    assert.equal(editorPolicy, 'camera=(), microphone=(self), geolocation=()');
    assert.equal(musicPolicy, 'camera=(), microphone=(self), geolocation=()');
    assert.equal(groups.find(g => g.source === '/app/music/beats/:path*')?.headers.find(h => h.key === 'Permissions-Policy')?.value, 'camera=(), microphone=(self), geolocation=()');
});

// Exactly these routes may use the microphone: the recording workspaces, My Voice (ADR-0404) and every page that renders
// the Dictate button (browser speech recognition). Adding one is a deliberate edit to this list.
const MICROPHONE_SOURCES = [
    '/app/editor/:path*', '/app/music/studio/:path*', '/app/music/beats/:path*', '/app/my-voice/:path*',
    '/app/create/:path*', '/app/chat/:path*', '/app/features/:path*', '/app/faceless-reel/:path*', '/app/oddlings/:path*',
    '/app/music/create/:path*', '/app/performance/:path*', '/app/text-to-speech/:path*', '/app/video-agent/:path*',
];

test('only the pinned routes grant the microphone, and only to this origin', async () => {
    const groups = await nextConfig.headers();
    const policyOf = group => group.headers.find(header => header.key === 'Permissions-Policy')?.value;
    const granting = groups.filter(group => /microphone=\((?!\))/.test(policyOf(group) ?? ''));
    assert.deepEqual(granting.map(group => group.source).sort(), [...MICROPHONE_SOURCES].sort());
    for (const group of granting) assert.equal(policyOf(group), 'camera=(), microphone=(self), geolocation=()', group.source);
    // The override must come after the site-wide rule: Next applies matching rules in order, the last value wins.
    const globalIndex = groups.findIndex(group => group.source === '/:path*');
    for (const group of granting) assert.ok(groups.indexOf(group) > globalIndex, group.source);
});

test('dictation pages match with and without a subpath; neighbouring pages keep the denial', async () => {
    const { default: { pathToRegexp } } = await import('next/dist/compiled/path-to-regexp/index.js');
    const groups = await nextConfig.headers();
    const policyFor = (pathname) => {
        let value;
        for (const group of groups) {
            if (!group.headers.some(h => h.key === 'Permissions-Policy')) continue;
            if (pathToRegexp(group.source).test(pathname)) value = group.headers.find(h => h.key === 'Permissions-Policy').value;
        }
        return value;
    };
    for (const page of ['/app/create', '/app/chat', '/app/chat/abc', '/app/features/storyboard', '/app/music/create', '/app/video-agent']) {
        assert.equal(policyFor(page), 'camera=(), microphone=(self), geolocation=()', page);
    }
    for (const page of ['/', '/app', '/app/library', '/app/account', '/app/music', '/app/creates', '/pricing']) {
        assert.equal(policyFor(page), 'camera=(), microphone=(), geolocation=()', page);
    }
});

test('the anon key in env is a publishable key, not a service-role key', async () => {
    // A service-role key pasted here would bypass RLS from the browser.
    const { NEXT_PUBLIC_SUPABASE_ANON_KEY: anon } = nextConfig.env;
    assert.ok(anon, 'NEXT_PUBLIC_SUPABASE_ANON_KEY is missing');
    assert.ok(anon.startsWith('sb_publishable_'), 'only a publishable key may be exposed to the client');
    for (const bad of ['service_role', 'sb_secret_']) {
        assert.ok(!anon.includes(bad), `client key must not contain ${bad}`);
    }
});

test('the camera is allowed on Photo Studio only; microphone and geolocation stay denied everywhere (ADR-0338 S2b)', async () => {
    const groups = await nextConfig.headers();
    const policyOf = group => group.headers.find(header => header.key === 'Permissions-Policy')?.value;
    const photo = groups.find(group => group.source === '/app/photo-studio/:path*');
    assert.equal(policyOf(photo), 'camera=(self), microphone=(), geolocation=()');
    // Exactly one rule may grant the camera, and none may grant the microphone to it or geolocation to anything.
    const granting = groups.filter(group => /camera=\((?!\))/.test(policyOf(group) ?? ''));
    assert.deepEqual(granting.map(group => group.source), ['/app/photo-studio/:path*']);
    for (const group of groups) {
        const policy = policyOf(group); if (!policy) continue;
        assert.match(policy, /geolocation=\(\)/, group.source);
        if (!MICROPHONE_SOURCES.includes(group.source)) assert.match(policy, /microphone=\(\)/, group.source);
        assert.doesNotMatch(policy, /\*/, group.source); // no wildcard origin delegation
    }
});

// The gate's own 401/403/429 answers are built in middleware.js and never pass
// through next.config's headers(), so they carry their own copy of each header.
test('the gate\'s error responses carry every hardening header', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../middleware.js', import.meta.url), 'utf8');
    const block = source.slice(source.indexOf('const ERROR_HEADERS = {'), source.indexOf('function jsonError('));
    for (const header of ["'content-security-policy': \"default-src 'none'", "'strict-transport-security': 'max-age=63072000; includeSubDomains; preload'",
        "'x-content-type-options': 'nosniff'", "'x-frame-options': 'DENY'", "'referrer-policy': 'strict-origin-when-cross-origin'",
        "'permissions-policy': 'camera=(), microphone=(), geolocation=()'"]) {
        assert.ok(block.includes(header), `ERROR_HEADERS lacks ${header}`);
    }
});
