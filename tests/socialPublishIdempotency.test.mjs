import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dispatchCarousel } from '../lib/social/carouselDispatch.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('dispatchCarousel fails closed immediately on submission_started without post_id/result/publish_id', async () => {
    let authorized = 0;
    let marked = 0;
    let handled = 0;
    const target = {
        target_id: 't-carousel-1',
        claim_key: 'c-1',
        network: 'facebook',
        external_account_id: '12345',
        provider_state: { submission_started: true },
        media: [
            { position: 0, media_type: 'image', r2_key: 'a.jpg', mime_type: 'image/jpeg', size_bytes: 1024 },
            { position: 1, media_type: 'image', r2_key: 'b.jpg', mime_type: 'image/jpeg', size_bytes: 1024 },
        ],
    };
    const out = await dispatchCarousel(
        target,
        'page-token',
        { cfg: {}, r2cfg: {}, env: {} },
        async () => { handled += 1; return { ok: true }; },
        async () => { authorized += 1; },
        async () => { marked += 1; },
    );
    assert.deepEqual(out, { ok: false, error: 'provider_result_unknown_reconcile_before_retry' });
    assert.equal(authorized, 0);
    assert.equal(marked, 0);
    assert.equal(handled, 0);
});

test('0709_youtube_submission_fence.sql widens mark_social_provider_submission to youtube with service_role-only ACLs', () => {
    const sql = read('packages/db/schema/supabase/0709_youtube_submission_fence.sql');
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.mark_social_provider_submission/);
    assert.match(sql, /'tiktok','youtube'/);
    assert.match(sql, /AND NOT \(provider_state \? 'submission_started'\)/);
    assert.match(sql, /REVOKE ALL ON FUNCTION public\.mark_social_provider_submission\(UUID,UUID,TEXT\) FROM PUBLIC, anon, authenticated;/);
    assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.mark_social_provider_submission\(UUID,UUID,TEXT\) TO service_role;/);
});

test('Composer guards rapid double-taps synchronously with submittingRef', () => {
    const src = read('app/veyrnox/app/publish/Composer.js');
    assert.match(src, /const submittingRef = useRef\(false\);/);
    assert.match(src, /if \(submittingRef\.current\) return;/);
    assert.match(src, /submittingRef\.current = true;\s*setSubmitting\(mode\);/);
    assert.match(src, /finally \{\s*submittingRef\.current = false;\s*setSubmitting\(false\);/);
});
