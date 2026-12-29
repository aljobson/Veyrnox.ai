// X and LinkedIn take the video's bytes from us (ADR-0093 amendment 1). Nothing here is public until the post is created.
import test from 'node:test';
import assert from 'node:assert/strict';
import { xVideoStep, linkedinVideoStep } from '../packages/adapters/social/videoUpload.js';
import { postFailureKey } from '../lib/social/postNotices.js';

const PART = 4 * 1024 * 1024;
const TOTAL = PART + 10;
const now = Date.now(), started = new Date(now).toISOString();
const source = 'https://acct.r2.cloudflarestorage.com/bucket/render.mp4?signature=private';
const input = { externalAccountId: 'member_1', caption: 'Original edit', mediaUrl: source, sizeBytes: TOTAL, now };
const json = (data, init) => Response.json(data, init);
function sourcePart(init) {
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(init.headers.Range).map(Number);
    return new Response(new Uint8Array(last - first + 1), { status: 206 });
}
const urn = 'urn:li:video:C5505AQH-oV1qvnFtKA';
const instructions = [
    { firstByte: 0, lastByte: PART - 1, uploadUrl: 'https://www.linkedin.com/dms-uploads/one' },
    { firstByte: PART, lastByte: TOTAL - 1, uploadUrl: 'https://www.linkedin.com/dms-uploads/two' },
];

function xServer(log, { status = { state: 'succeeded' }, override = () => undefined } = {}) {
    return async (url, init = {}) => {
        const u = new URL(url), method = init.method || 'GET';
        assert.equal(init.redirect, 'manual');
        if (u.hostname.endsWith('r2.cloudflarestorage.com')) { assert.equal(init.headers.Authorization, undefined); return sourcePart(init); }
        assert.equal(u.hostname, 'api.x.com'); assert.equal(init.headers.Authorization, 'Bearer x-token');
        log.push(`${method} ${u.pathname}`);
        const replaced = override(u, init, log); if (replaced) return replaced;
        if (u.pathname === '/2/media/upload/initialize') {
            assert.deepEqual(JSON.parse(init.body), { media_type: 'video/mp4', total_bytes: TOTAL, media_category: 'tweet_video' });
            return json({ data: { id: '1880028106020515840' } });
        }
        if (u.pathname.endsWith('/append')) { log.push(`segment ${init.body.get('segment_index')} ${init.body.get('media').size}`); return json({ data: {} }); }
        if (u.pathname.endsWith('/finalize')) return json({ data: { id: '1880028106020515840', processing_info: { state: 'pending', check_after_secs: 1 } } });
        if (u.pathname === '/2/media/upload') { assert.equal(u.searchParams.get('media_id'), '1880028106020515840'); return json({ data: status ? { processing_info: status } : {} }); }
        if (u.pathname === '/2/tweets') { assert.deepEqual(JSON.parse(init.body), { text: 'Original edit', media: { media_ids: ['1880028106020515840'] } }); return json({ data: { id: '555' } }); }
        throw new Error('unexpected request');
    };
}

function linkedinServer(log, { status = 'AVAILABLE', override = () => undefined } = {}) {
    return async (url, init = {}) => {
        const u = new URL(url), method = init.method || 'GET';
        assert.equal(init.redirect, 'manual');
        if (u.hostname.endsWith('r2.cloudflarestorage.com')) return sourcePart(init);
        log.push(`${method} ${u.pathname}${u.search}`);
        const replaced = override(u, init, log); if (replaced) return replaced;
        if (u.pathname.startsWith('/dms-uploads/')) {
            assert.equal(method, 'PUT'); assert.equal(init.headers.Authorization, undefined, 'the account token never goes to the upload address');
            return new Response(null, { headers: { etag: `"tag-${u.pathname.split('/').pop()}"` } });
        }
        assert.equal(u.hostname, 'api.linkedin.com'); assert.equal(init.headers.Authorization, 'Bearer li-token'); assert.match(init.headers['Linkedin-Version'], /^\d{6}$/);
        if (u.search === '?action=initializeUpload') {
            assert.deepEqual(JSON.parse(init.body), { initializeUploadRequest: { owner: 'urn:li:person:member_1', fileSizeBytes: TOTAL, uploadCaptions: false, uploadThumbnail: false } });
            return json({ value: { video: urn, uploadToken: '', uploadInstructions: instructions } });
        }
        if (u.search === '?action=finalizeUpload') {
            assert.deepEqual(JSON.parse(init.body), { finalizeUploadRequest: { video: urn, uploadToken: '', uploadedPartIds: ['"tag-one"', '"tag-two"'] } });
            return new Response(null);
        }
        if (u.pathname === `/rest/videos/${encodeURIComponent(urn)}`) return json({ status });
        if (u.pathname === '/rest/posts') {
            const body = JSON.parse(init.body);
            assert.equal(body.author, 'urn:li:person:member_1'); assert.equal(body.commentary, 'Original edit'); assert.deepEqual(body.content, { media: { id: urn } });
            return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:7' } });
        }
        throw new Error('unexpected request');
    };
}

test('X uploads in ordered parts, saves the upload, then marks and posts once processing succeeds', async () => {
    const log = [];
    const first = await xVideoStep('x-token', input, xServer(log), () => assert.fail('nothing is public yet'));
    assert.deepEqual(first.providerState, { upload_id: '1880028106020515840', started_at: started }); assert.equal(first.inProgress, true);
    assert.deepEqual(log.filter(line => line.startsWith('segment')), [`segment 0 ${PART}`, 'segment 1 10']);
    assert.equal(log.at(-1), 'POST /2/media/upload/1880028106020515840/finalize');
    log.length = 0;
    const done = await xVideoStep('x-token', { ...input, state: first.providerState }, xServer(log), async () => log.push('mark'));
    assert.deepEqual(log, ['GET /2/media/upload', 'mark', 'POST /2/tweets']);
    assert.deepEqual(done, { ok: true, platformPostId: '555', platformPostUrl: 'https://x.com/i/web/status/555' });
});

test('LinkedIn uploads each part where it is told, saves the video, then marks and posts once it is available', async () => {
    const log = [];
    const first = await linkedinVideoStep('li-token', input, linkedinServer(log), () => assert.fail('nothing is public yet'));
    assert.deepEqual(first.providerState, { upload_id: urn, started_at: started });
    assert.deepEqual(log, ['POST /rest/videos?action=initializeUpload', 'PUT /dms-uploads/one', 'PUT /dms-uploads/two', 'POST /rest/videos?action=finalizeUpload']);
    log.length = 0;
    const done = await linkedinVideoStep('li-token', { ...input, state: first.providerState }, linkedinServer(log), async () => log.push('mark'));
    assert.deepEqual(log, [`GET /rest/videos/${encodeURIComponent(urn)}`, 'mark', 'POST /rest/posts']);
    assert.deepEqual(done, { ok: true, platformPostId: 'urn:li:share:7', platformPostUrl: 'https://www.linkedin.com/feed/update/urn:li:share:7/' });
});

const networks = [
    { name: 'X', step: xVideoStep, token: 'x-token', id: '1880028106020515840', server: (log, o = {}) => xServer(log, { ...o, status: o.status === undefined ? undefined : { state: o.status } }),
        waiting: ['pending', 'in_progress'], failed: 'failed', failure: 'media_processing_failed', post: '/2/tweets' },
    { name: 'LinkedIn', step: linkedinVideoStep, token: 'li-token', id: urn, server: linkedinServer,
        waiting: ['PROCESSING', 'WAITING_UPLOAD'], failed: 'PROCESSING_FAILED', failure: 'linkedin_video_failed', post: '/rest/posts' },
];

for (const n of networks) {
    const saved = { upload_id: n.id, started_at: started };
    test(`${n.name} waits while processing and never posts a video that failed or has an unknown state`, async () => {
        for (const status of n.waiting) {
            const log = [], step = await n.step(n.token, { ...input, state: saved }, n.server(log, { status }), () => assert.fail('not ready'));
            assert.equal(step.inProgress, true); assert.deepEqual(step.providerState, saved); assert.equal(log.length, 1);
        }
        for (const status of [n.failed, 'something-new']) {
            const log = [];
            await assert.rejects(n.step(n.token, { ...input, state: saved }, n.server(log, { status }), () => assert.fail('not ready')), status === n.failed ? new RegExp(n.failure) : /invalid_video_status/);
            assert.equal(log.length, 1);
        }
    });

    test(`${n.name} keeps waiting when the status check itself is refused for being busy`, async () => {
        for (const status of [429, 500, 503]) {
            const step = await n.step(n.token, { ...input, state: saved }, n.server([], { override: () => json({}, { status }) }), () => assert.fail('not ready'));
            assert.equal(step.inProgress, true); assert.deepEqual(step.providerState, saved);
        }
        await assert.rejects(n.step(n.token, { ...input, state: saved }, n.server([], { override: () => json({}, { status: 403 }) }), () => assert.fail('not ready')), /video_status_failed_403/);
    });

    test(`${n.name} never sends a second post when an earlier attempt may have gone through`, async () => {
        await assert.rejects(n.step(n.token, { ...input, state: { ...saved, submission_started: true } }, () => assert.fail('contacted the network again')), /provider_result_unknown_reconcile_before_retry/);
        let posts = 0;
        const lost = n.server([], { override: u => { if (u.pathname === n.post) { posts++; throw new Error('connection lost after accept'); } } });
        await assert.rejects(n.step(n.token, { ...input, state: saved }, lost, async () => {}), /connection lost/); assert.equal(posts, 1);
        await assert.rejects(n.step(n.token, { ...input, state: saved }, n.server([], { override: u => u.pathname === n.post ? assert.fail('posted without a claim') : undefined }), async () => { throw new Error('submission_claim_lost'); }), /submission_claim_lost/);
    });

    test(`${n.name} refuses stale or malformed saved uploads before any request`, async () => {
        for (const state of [{ ...saved, upload_id: '../../private' }, { ...saved, started_at: 'bad' }, { ...saved, started_at: new Date(now - 3 * 3600000).toISOString() }])
            await assert.rejects(n.step(n.token, { ...input, state }, () => assert.fail('contacted the network')));
    });

    test(`${n.name} fails a refused upload without posting, and the reason is one people are shown`, async () => {
        for (const [status, reason] of [[401, 'reconnect'], [429, 'busy'], [500, 'uploadFailed']]) {
            const log = [], error = await n.step(n.token, input, n.server(log, { override: () => json({ message: 'private detail', title: 'private detail' }, { status }) })).catch(e => e);
            assert.equal(postFailureKey(error.message), `app.publish.composer.failure.${reason}`); assert.doesNotMatch(error.message, /private/); assert.equal(log.length, 1);
        }
        await assert.rejects(n.step(n.token, input, n.server([], { override: () => new Response(null, { status: 302, headers: { location: 'https://attacker.test' } }) })), /provider_redirect_rejected/);
    });

    test(`${n.name} never uploads a short or wrong source part`, async () => {
        for (const bad of [new Response(new Uint8Array(3), { status: 206 }), new Response(new Uint8Array(TOTAL), { status: 200 }), new Response(null, { status: 404 })]) {
            const log = [], serve = n.server(log);
            await assert.rejects(n.step(n.token, input, (url, init) => url === source ? Promise.resolve(bad) : serve(url, init)), /source_fetch_failed/);
            assert.equal(log.length, 1, 'only the upload was opened');
        }
    });

    test(`${n.name} stops an upload that runs past its time limit`, async () => {
        let time = 0; const log = [];
        await assert.rejects(n.step(n.token, { ...input, clock: () => (time += 90_000) }, n.server(log)), /video_upload_timeout/);
        assert.ok(!log.some(line => line.includes(n.post)));
    });
}

test('X posts when the status has no processing details left', async () => {
    const done = await xVideoStep('x-token', { ...input, state: { upload_id: '1880028106020515840', started_at: started } }, xServer([], { status: null }), async () => {});
    assert.equal(done.ok, true);
});

test('LinkedIn upload addresses must be LinkedIn’s and cover the whole file exactly once', async () => {
    const [one, two] = instructions;
    for (const parts of [[], [one], [two, one], [{ ...one, lastByte: PART }, two], [one, { ...two, uploadUrl: 'https://linkedin.com.attacker.test/x' }],
        [one, { ...two, uploadUrl: 'http://www.linkedin.com/x' }], [one, { ...two, uploadUrl: 'https://user:pass@www.linkedin.com/x' }], [one, { ...two, lastByte: TOTAL }], 'nope']) {
        const log = [];
        await assert.rejects(linkedinVideoStep('li-token', input, linkedinServer(log, { override: u => u.search === '?action=initializeUpload' ? json({ value: { video: urn, uploadToken: '', uploadInstructions: parts } }) : undefined })), /video_init_failed/);
        assert.equal(log.length, 1);
    }
    await assert.rejects(linkedinVideoStep('li-token', input, linkedinServer([], { override: u => u.pathname.startsWith('/dms-uploads/') ? new Response(null) : undefined })), /video_upload_failed/, 'a part without its receipt is not finished');
});
