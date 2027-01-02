import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Route handlers outside /api/v1 carry no verified user: middleware.js does not
// run on other /api/* paths, so an inbound x-veyrnox-auth-* header is not
// stripped there. Each one is listed here with what protects it (CLAUDE.md,
// "Routes outside the gate"). A new one fails this test until it is added on
// purpose.
const OUTSIDE = {
    'app/api/auth/session/route.js': 'same-origin CSRF + HttpOnly refresh credential',
    'app/auth/mobile/route.js': 'public redirect to a fixed app address; forwards only a well-formed PKCE code',
    'app/auth/mobile/start/route.js': 'public redirect to our Supabase authorize endpoint; only a known provider and a well-formed PKCE challenge, fixed return address',
    'app/social/connect/mobile/[network]/route.js': 'public redirect to a fixed app address; forwards only a code and our signed state for a known network',
    'app/.well-known/oauth-protected-resource/api/v1/mcp/route.js': 'public OAuth metadata',
    'app/.well-known/oauth-protected-resource/api/v1/developer/route.js': 'public OAuth metadata',
    'app/.well-known/apple-app-site-association/route.js': 'public app-link association; fixed constants, 404 until configured',
    'app/.well-known/assetlinks.json/route.js': 'public app-link association; fixed constants, 404 until configured',
    'app/api/catalog/route.js': 'public read',
    'app/api/status/route.js': 'public read',
    'app/api/developer/openapi/route.js': 'public read',
    'app/api/credit-packs/route.js': 'public read',
    'app/api/credit-subscription-plans/route.js': 'public read',
    'app/api/cinema-pass-plans/route.js': 'public read',
    'app/api/cinema/voting/route.js': 'public read',
    'app/api/cinema/discovery/route.js': 'public read',
    'app/api/cinema/posters/[id]/route.js': 'public read',
    'app/api/cinema/winners/route.js': 'public read',
    'app/api/cinema/comments/route.js': 'public read',
    'app/api/cinema/story-polls/route.js': 'public read',
    'app/api/cinema/titles/route.js': 'public read',
    'app/api/cinema/titles/[id]/route.js': 'public read',
    'app/api/popular-templates/route.js': 'public read',
    'app/api/presets/route.js': 'public read',
    'app/api/templates/route.js': 'public read',
    'app/api/templates/[id]/route.js': 'public read',
    'app/api/template-catalog/route.js': 'public read',
    'app/api/template-catalog/ready/route.js': 'public read',
    'app/api/webhook/fal/route.js': 'provider signature',
    'app/api/webhook/kie/route.js': 'provider signature',
    'app/api/webhook/openrouter/route.js': 'provider signature',
    'app/api/webhook/crun/[token]/route.js': 'signed token',
    'app/api/webhook/social/meta/route.js': 'provider signature',
    'app/api/webhook/stripe/route.js': 'provider signature',
    'app/api/webhook/revenuecat/route.js': 'provider signature',
    'app/api/webhook/montage/route.js': 'provider signature',
    'app/api/webhook/editor-render/route.js': 'runner HMAC-SHA256 over timestamp and raw body',
    'app/api/webhook/cinema-stream/route.js': 'provider signature',
    'app/api/admin/reap-assets/route.js': 'access + token',
    'app/api/admin/top-up-backfill/route.js': 'access + token',
    'app/media/social/[token]/route.js': 'signed token',
    'app/media/speech/[token]/route.js': 'signed token',
    'app/api/social/approvals/[token]/route.js': 'signed token',
    'app/api/social/team/[token]/route.js': 'signed token',
    'app/api/publish/v1/accounts/route.js': 'publish API key',
    'app/api/publish/v1/posts/route.js': 'publish API key',
    'app/s/[slug]/go/[itemId]/route.js': 'public SmartLink redirect',
    'app/api/turnstile-failure/route.js': 'rate limit + fixed body',
    'app/api/music/public/[slug]/route.js': 'public music read',
    'app/api/music/public/[slug]/asset/route.js': 'public music read',
    'app/api/music/profiles/[handle]/route.js': 'public music read',
    'app/api/music/best-of/route.js': 'public music read',
    'app/api/music/albums/[slug]/route.js': 'public music read',
    'app/api/music/albums/[slug]/artwork/route.js': 'public music read',
    'app/api/music/shared/[token]/route.js': 'unguessable share token, stored as a hash',
    'app/api/music/shared/[token]/asset/route.js': 'unguessable share token, stored as a hash',
};

const ROOT = fileURLToPath(new URL('..', import.meta.url));
function routeFiles(dir) {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return routeFiles(path);
        return name === 'route.js' ? [relative(ROOT, path).split('\\').join('/')] : [];
    });
}
const found = routeFiles(join(ROOT, 'app')).filter((f) => !f.startsWith('app/api/v1/'));

test('every route outside /api/v1 is listed with its protection', () => {
    assert.deepEqual([...found].sort(), Object.keys(OUTSIDE).sort());
});

test('no route outside /api/v1 reads a client-spoofable identity header', () => {
    for (const file of found) {
        assert.ok(!/x-veyrnox-auth/.test(readFileSync(join(ROOT, file), 'utf8')), `${file} reads x-veyrnox-auth-*`);
    }
});

test('the admin routes check Cloudflare Access and a token', () => {
    for (const file of found.filter((f) => OUTSIDE[f] === 'access + token')) {
        const src = readFileSync(join(ROOT, file), 'utf8');
        assert.match(src, /requireAccess\(req\)/, file);
        assert.match(src, /tokenMatches\(/, file);
    }
});

test('customer Publish routes authenticate a scoped API key', () => {
    for (const file of found.filter((f) => OUTSIDE[f] === 'publish API key')) {
        assert.match(readFileSync(join(ROOT, file), 'utf8'), /authenticateSocialCustomerApiRequest\(/, file);
    }
});

test('the session BFF is POST-only and owns its exact-origin cookie protection', () => {
    const src = readFileSync(join(ROOT, 'app/api/auth/session/route.js'), 'utf8');
    assert.match(src, /export async function POST\(req\)/);
    assert.equal(src.match(/^export /gm).length, 1);
    assert.match(src, /createBrowserSessionHandler/);
    const helper = readFileSync(join(ROOT, 'lib/browserSession.js'), 'utf8');
    assert.match(helper, /req\.headers\.get\('origin'\) !== new URL\(req\.url\)\.origin/);
    assert.match(helper, /x-session-request/);
    assert.match(helper, /HttpOnly; Secure; SameSite=Strict/);
});

// An anonymous write: the Worker limits it per connecting IP before the app,
// and the handler takes one Turnstile error code or one fixed word and
// nothing else (ADR-0026 amendments 2 and 5, tests/turnstileFailureReport.test.mjs).
test('the anonymous report is rate limited in the Worker and handled in one place', () => {
    const worker = readFileSync(join(ROOT, 'worker.js'), 'utf8');
    const fetchHandler = worker.slice(worker.indexOf('async fetch(request, env, ctx) {'), worker.indexOf('async scheduled('));
    assert.ok(fetchHandler.indexOf('turnstileReportRateLimit(request, env)') > 0, 'worker.js does not limit the report');
    assert.ok(fetchHandler.indexOf('turnstileReportRateLimit(request, env)') < fetchHandler.indexOf('handler.fetch('), 'limited after the app');
    for (const file of found.filter((f) => OUTSIDE[f] === 'rate limit + fixed body')) {
        const src = readFileSync(join(ROOT, file), 'utf8');
        assert.match(src, /export async function POST\(request\) \{\s*return acceptTurnstileFailure\(request\);\s*\}/, file);
        assert.equal(src.match(/^export /gm).length, 1, `${file} answers POST only`);
    }
});

test('CLAUDE.md names the public routes', () => {
    const rules = readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8');
    for (const path of ['/api/catalog', '/api/status', '/api/developer/openapi', '/api/credit-packs', '/api/cinema/titles', '/api/cinema/posters/:id', '/api/cinema/voting', '/api/cinema/discovery', '/api/cinema/winners', '/api/cinema/comments', '/api/cinema/story-polls', '/api/credit-subscription-plans', '/api/cinema-pass-plans', '/api/webhook/*', '/api/admin/*', '/media/social/:token', '/media/speech/:token', '/api/social/approvals/:token', '/api/social/team/:token', '/api/publish/v1/*', '/api/turnstile-failure', '/api/music/public/:slug', '/api/music/profiles/:handle', '/api/music/shared/:token', '/api/music/best-of', '/api/music/albums/:slug']) {
        assert.ok(rules.includes(path), `CLAUDE.md does not mention ${path}`);
    }
});

// The public Music pages are read by signed-out visitors with a plain fetch, so
// their reads cannot live under /api/v1: the middleware answers 401 there before
// any handler runs. Each stays behind its own feature switch and a strict id shape.
test('public Music reads live outside the gate and their pages call them there', () => {
    const publicMusic = found.filter((f) => f.startsWith('app/api/music/'));
    assert.equal(publicMusic.length, 8); // + /api/music/best-of (0535), album read + artwork (0600)
    for (const file of publicMusic) {
        const src = readFileSync(join(ROOT, file), 'utf8');
        assert.equal(src.match(/^export /gm).length, 1, `${file} answers GET only`);
        assert.match(src, /export async function GET\(/, file);
        assert.match(src, /music(?:Publication|Distribution|Albums)Enabled\(\)/, `${file} has no feature switch`);
        assert.match(src, /(?:_RE\.test|validAlbumSlug)\(/, `${file} does not check its id shape`);
        assert.ok(!src.includes('/api/v1/'), `${file} points a visitor at a gated address`);
    }
    for (const name of ['MusicPublicTrack.jsx', 'MusicPublicProfile.jsx', 'MusicSharedSong.jsx', 'MusicPublicAlbum.jsx']) {
        const src = readFileSync(join(ROOT, 'app/veyrnox/_components/music', name), 'utf8');
        assert.ok(!/fetch\(`\/api\/v1\//.test(src), `${name} reads a gated address with no token`);
        assert.match(src, /fetch\(`\/api\/music\//, name);
    }
});
