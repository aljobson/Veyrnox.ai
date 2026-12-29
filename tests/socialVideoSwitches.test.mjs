// Each network's video opens on its own (ADR-0093 amendment 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { networkMedia, videoDestinationEnabled } from '../lib/social/networks.js';
import { postCapabilityError } from '../lib/social/postCapabilities.js';
import { runPublishSweep } from '../lib/socialPublishSweep.js';
import { encryptToken, tokenCryptoConfig } from '../lib/social/tokenCrypto.js';

const SWITCHES = { instagram: 'instagramVideo', facebook: 'facebookVideo', tiktok: 'tiktokVideo', twitter: 'xVideo', linkedin: 'linkedinVideo' };
const proxy = { PUBLIC_HOST: 'https://veyrnox.test', SOCIAL_MEDIA_PROXY_SECRET: 'test-proxy', PUBLISH_EXTENDED_NETWORKS_ENABLED: 'true' };
const flags = values => ({ ...proxy, PUBLISH_RUNTIME_FLAGS: JSON.stringify({ videoDestinations: 'false', ...values }) });
const open = env => Object.keys(SWITCHES).filter(key => networkMedia(key, env).includes('video'));

test('one switch opens video for one network and leaves images and the others alone', () => {
    assert.deepEqual(open(flags({})), []);
    for (const [key, name] of Object.entries(SWITCHES)) {
        const env = flags({ [name]: 'true' });
        assert.deepEqual(open(env), [key]);
        assert.equal(postCapabilityError([{ network: key }], [{ media_type: 'video' }], '', env), null);
        for (const other of Object.keys(SWITCHES)) assert.ok(networkMedia(other, env).includes('image'));
        assert.deepEqual(open({ ...env, PUBLISH_VIDEO_DESTINATIONS_ENABLED: 'false' }), [], 'the emergency stop closes them all');
        assert.equal(postCapabilityError([{ network: key }], [{ media_type: 'video' }], '', { ...env, PUBLISH_RELEASED_NETWORKS: 'youtube' }), 'network_unavailable');
    }
    assert.deepEqual(open(flags({ videoDestinations: 'true' })), Object.keys(SWITCHES));
    assert.equal(videoDestinationEnabled('pinterest', flags({ xVideo: 'true' })), false);
});

test('only the networks that fetch the file from us need the media proxy', () => {
    const env = { ...flags(Object.fromEntries(Object.values(SWITCHES).map(name => [name, 'true']))), SOCIAL_MEDIA_PROXY_SECRET: '' };
    assert.deepEqual(open(env), ['twitter', 'linkedin']);
});

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'service-test' };
const cryptoCfg = tokenCryptoConfig({ SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') });
const deps = { cfg, cryptoCfg, r2cfg: { accountId: 'acct', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'bucket' } };
const uploadId = { twitter: '1880028106020515840', linkedin: 'urn:li:video:C5505AQH' };
const ready = { twitter: { data: { processing_info: { state: 'succeeded' } } }, linkedin: { status: 'AVAILABLE' } };

async function sweep(network, providerState, env, handler, controls = {}) {
    const row = { target_id: '11111111-1111-4111-8111-111111111111', claim_key: '22222222-2222-4222-8222-222222222222', account_id: '33333333-3333-4333-8333-333333333333',
        network, external_account_id: 'member1', access_token_enc: await encryptToken('access-token', cryptoCfg), media_type: 'video', mime_type: 'video/mp4', size_bytes: 1000,
        r2_key: 'outputs/owner/render.mp4', global_text: 'Original edit', provider_state: providerState, ...controls.row };
    const real = globalThis.fetch, order = []; let report, terminal;
    globalThis.fetch = async (url, init = {}) => {
        const u = new URL(url), name = u.pathname.split('/').pop();
        if (u.hostname !== 'db.test') { order.push(`${init.method || 'GET'} ${name}`); return handler(u, init); }
        order.push(name);
        const args = JSON.parse(init.body);
        if (name === 'authorize_social_target_dispatch') return Response.json(args.p_target_id.startsWith('0000') ? { ok: false, code: 'CLAIM_LOST' } : { ok: !controls.held, code: controls.held ? 'MEDIA_HELD' : undefined });
        if (name === 'claim_due_social_post_targets_v2') return Response.json([row, ...(controls.extraRows || []).map(extra => ({ ...row, ...extra }))]);
        if (name === 'mark_social_provider_submission') { assert.equal(args.p_network, network); return Response.json(controls.markRefused ? null : { ok: true }); }
        if (name === 'checkpoint_social_carousel') return Response.json({ ok: true });
        if (name === 'report_social_post_progress') { report = args; return Response.json({ ok: true }); }
        if (name === 'complete_social_post_target') { terminal = args; return Response.json({ ok: true }); }
        throw new Error(`unexpected RPC ${name}`);
    };
    try { return { result: await runPublishSweep({ ...deps, publicHost: env.PUBLIC_HOST, mediaProxySecret: env.SOCIAL_MEDIA_PROXY_SECRET, env }), order, report, terminal }; } finally { globalThis.fetch = real; }
}
const noContact = () => assert.fail('contacted the network');

for (const network of ['twitter', 'linkedin']) {
    const env = flags({ [SWITCHES[network]]: 'true' });
    const saved = () => ({ upload_id: uploadId[network], started_at: new Date().toISOString() });

    test(`${network}: a closed switch sends nothing, even after the upload, and still reports an unknown result honestly`, async () => {
        for (const state of [{}, saved()]) assert.equal((await sweep(network, state, flags({}), noContact)).terminal.p_error, 'video_destinations_not_open');
        assert.equal((await sweep(network, { ...saved(), submission_started: true }, flags({}), noContact)).terminal.p_error, 'provider_result_unknown_reconcile_before_retry');
    });

    test(`${network}: unsupported files fail before any request`, async () => {
        for (const row of [{ mime_type: 'video/webm' }, { size_bytes: 0 }, { size_bytes: 101 * 1024 * 1024 }]) assert.equal((await sweep(network, {}, env, noContact, { row })).terminal.p_error, 'unsupported_video');
    });

    test(`${network}: a ready video is marked, posted once and completed with its link`, async () => {
        const out = await sweep(network, saved(), env, (u, init) => init.method === 'POST'
            ? (network === 'twitter' ? Response.json({ data: { id: '555' } }) : new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:7' } }))
            : Response.json(ready[network]));
        assert.equal(out.terminal.p_ok, true); assert.match(out.terminal.p_platform_post_url, /555|urn:li:share:7/);
        const posts = out.order.flatMap((name, i) => name.startsWith('POST ') ? [i] : []);
        assert.equal(posts.length, 1); assert.equal(out.order[posts[0] - 1], 'mark_social_provider_submission');
    });

    test(`${network}: a refused claim or a held file is never posted`, async () => {
        const status = (_u, init) => init.method === 'POST' ? assert.fail('posted') : Response.json(ready[network]);
        assert.equal((await sweep(network, saved(), env, status, { markRefused: true })).terminal.p_error, 'submission_claim_lost');
        // Production leaves the general hold check off; these videos are checked either way.
        for (const holds of [env, { ...env, SOCIAL_HOLD_CHECKS_ENABLED: 'false' }, { ...env, SOCIAL_HOLD_CHECKS_ENABLED: 'true' }]) {
            const late = await sweep(network, saved(), holds, status, { held: true });
            assert.equal(late.result.deferred, 1); assert.equal(late.terminal, undefined); assert.ok(!late.order.includes('mark_social_provider_submission'));
            assert.equal((await sweep(network, {}, holds, noContact, { held: true })).result.deferred, 1);
        }
    });

    test(`${network}: a slow upload makes the next one wait for a later sweep without failing it`, async () => {
        const real = Date.now, second = '44444444-4444-4444-8444-444444444444'; let skew = 0, opened = 0;
        Date.now = () => real() + skew;
        try {
            const out = await sweep(network, {}, env, () => { opened++; skew = 3 * 60 * 1000; return Response.json({}, { status: 500 }); }, { extraRows: [{ target_id: second }] });
            assert.equal(opened, 1); assert.equal(out.result.failed, 1); assert.notEqual(out.terminal.p_target_id, second);
            assert.equal(out.report.p_target_id, second); assert.deepEqual(out.report.p_provider_state, {}); assert.ok(Date.parse(out.report.p_next_check_at) > real());
        } finally { Date.now = real; }
    });
}

for (const network of ['instagram', 'facebook']) test(`${network}: a video put on hold is not sent even with the general hold check off`, async () => {
    const env = flags({ [SWITCHES[network]]: 'true' }), row = { external_account_id: '123456' };
    const state = network === 'instagram' ? { container_id: '789', started_at: new Date().toISOString() } : {};
    const out = await sweep(network, state, env, (_u, init) => init?.method === 'POST' ? assert.fail('posted') : Response.json({ status_code: 'FINISHED' }), { held: true, row });
    assert.equal(out.result.deferred, 1); assert.equal(out.terminal, undefined); assert.ok(!out.order.includes('mark_social_provider_submission'));
});

test('TikTok video keeps following the general hold check', async () => {
    const seen = async general => {
        let sent = 0;
        const out = await sweep('tiktok', {}, { ...flags({ tiktokVideo: 'true' }), SOCIAL_HOLD_CHECKS_ENABLED: general }, () => { sent++; return Response.json({ data: { publish_id: 'v1' }, error: { code: 'ok' } }); }, { held: true });
        return { sent, deferred: out.result.deferred };
    };
    assert.deepEqual(await seen('true'), { sent: 0, deferred: 1 });
    assert.deepEqual(await seen('false'), { sent: 1, deferred: undefined });
});

test('a carousel holding a video anywhere is hold-checked too, and an image-only one follows the general check', async () => {
    const item = (media_type, position) => ({ position, media_type, r2_key: `assets/${position}`, mime_type: media_type === 'video' ? 'video/mp4' : 'image/jpeg', size_bytes: 1000 });
    const seen = async types => {
        const media = types.map(item);
        let sent = 0;
        const out = await sweep('instagram', {}, flags({ instagramVideo: 'true' }), (_u, init) => { if (init?.method === 'POST') sent++; return Response.json({ id: '789', status_code: 'FINISHED' }); },
            { held: true, row: { ...media[0], external_account_id: '123456', media } });
        return { sent, deferred: out.result.deferred };
    };
    for (const types of [['image', 'video'], ['video', 'image']]) assert.deepEqual(await seen(types), { sent: 0, deferred: 1 }, types.join('-'));
    const images = await seen(['image', 'image']);
    assert.ok(images.sent > 0); assert.equal(images.deferred, undefined);
});
