import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, t } from './helpers/publishQaHarness.mjs';
import { ownedPublishUpload } from '../app/veyrnox/_lib/editorDelivery.mjs';
import { postFailureKey } from '../app/veyrnox/_lib/publishPresentation.js';
import { LOCALES } from '../lib/i18n/locales.mjs';

const composer = 'app/veyrnox/app/publish/Composer.js';
const uploadId = '11111111-1111-4111-8111-111111111111';
const post = (n, extra = {}) => ({ id: `post-${n}`, status: 'published', scheduled_at: '2026-12-01T10:00:00Z', created_at: `2026-12-01T10:00:00.${String(999 - n).padStart(3, '0')}123+00:00`,
  global_text: `Post number ${n}.`, media: [], targets: [], ...extra });
const snapshot = { brandId: 'brand' };

function list(listSocialPosts) {
  return mount(composer, 'ScheduledPosts', { props: { refreshToken: 0 }, mocks: {
    '../../../lib/socialPostsClient.js': { listSocialPosts, newIdempotencyKey: () => 'key' },
    '../../../lib/socialBrandSelection.js': { getSocialBrandSnapshot: () => snapshot, onSocialBrandChange: () => () => {}, assertSocialBrandSnapshot() {} },
    '../../../lib/calendarClient.js': { calendarClient: () => ({ current: () => true, retire() {} }), classifyCalendarWriteError() {} },
  } });
}

test('an uploaded image can be used again', async () => {
  const uploads = async () => ({ uploads: [{ id: uploadId, mime_type: 'image/png', url: 'https://storage.test/image' }] });
  assert.deepEqual(await ownedPublishUpload(uploads, uploadId), { uploadId, mediaType: 'image', thumbUrl: 'https://storage.test/image' });
});

test('a failed post shows its reason in words, and a post without media still renders', async () => {
  const target = { id: 'target', network: 'twitter', publish_status: 'failed', last_error: 'provider_result_unknown_reconcile_before_retry' };
  const page = list(async () => ({ brand_id: 'brand', posts: [post(1, { status: 'failed', targets: [target] }), post(2, { targets: [{ id: 'ok', network: 'facebook', publish_status: 'published' }] })] }));
  await page.settle();
  assert.ok(page.text().includes('X: We could not confirm whether this post went out. Check the network before you post it again.'));
  assert.ok(page.text().includes('Post number 2.'));
  assert.equal(page.nodes().some((node) => node.props.title?.includes('reconcile')), false);
});

test('stored failure codes map to words, and unknown provider text never reaches the page', () => {
  for (const [code, reason] of [
    ['account_disconnected', 'disconnected'], ['token_refresh_failed', 'reconnect'], ['provider_request_failed_401', 'reconnect'],
    ['provider_request_failed_429', 'busy'], ['provider_request_failed_500', 'general'], ['poll_timeout', 'checkNetwork'],
    ['missing_media', 'mediaMissing'], ['source_media_fetch_failed_404', 'mediaMissing'], ['unsupported_image', 'media'],
    ['caption_too_long', 'caption'], ['google_post_rejected', 'rejected'], ['copyright', 'rejected'],
    ['upload_init_failed_500: {"error":"secret"}', 'uploadFailed'], ['draft_discarded', 'discarded'], ['approval_rejected', 'reviewerRejected'],
    ['Something odd the network said', 'general'], ['constructor', 'general'], [null, 'general'], [undefined, 'general'],
  ]) assert.equal(postFailureKey(code), `app.publish.composer.failure.${reason}`, String(code));
});

test('every failure sentence exists in every language', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync('lib/social/postNotices.js', 'utf8');
  const reasons = [...source.slice(source.indexOf('const FAILURE_CODES'), source.indexOf('const failureReasons')).matchAll(/^ {2}(\w+): \[/gm)].map((m) => m[1]);
  assert.ok(reasons.length >= 12);
  for (const { code } of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${code}/publish-composer.mjs`);
    for (const reason of [...reasons, 'general']) assert.ok(messages[`app.publish.composer.failure.${reason}`], `${code}: ${reason}`);
  }
});

test('posts past the first 50 load from the last row, and a failed page keeps the list', async () => {
  const asked = [];
  let broken = true;
  const page = list(async (query) => {
    asked.push(query);
    if (!query.beforeId) return { brand_id: 'brand', posts: Array.from({ length: 50 }, (_, i) => post(i)) };
    if (broken) throw new Error('offline');
    return { brand_id: 'brand', posts: [post(49), post(50)] };
  });
  await page.settle();
  const more = t('app.publish.composer.loadMore');
  await page.click(more);
  assert.ok(page.text().includes('Post number 49.') && page.text().includes(t('app.publish.composer.postsLoad')));
  broken = false;
  await page.click(more);
  assert.equal(asked.at(-1).beforeId, 'post-49');
  assert.equal(asked.at(-1).beforeCreatedAt, post(49).created_at);
  assert.equal(page.text().split('Post number 49.').length, 2, 'no duplicate row');
  assert.ok(page.text().includes('Post number 50.'));
  assert.equal(page.buttons(more).length, 0);
});

test('a short list offers nothing more to load', async () => {
  const page = list(async () => ({ brand_id: 'brand', posts: [post(1)] }));
  await page.settle();
  assert.equal(page.buttons(t('app.publish.composer.loadMore')).length, 0);
});

test('leaving with unsaved text warns, and an empty composer does not', async () => {
  const before = globalThis.window;
  const listeners = new Map();
  globalThis.window = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name) => listeners.delete(name) };
  try {
    const page = mount(composer, 'Composer', { props: { accounts: [] }, mocks: { './usePublishBrandKit.js': { usePublishBrandKit: () => ({ data: null }) } } });
    await page.settle();
    assert.equal(listeners.has('beforeunload'), false);
    const type = (value) => page.act(() => page.nodes().find((node) => node.props.id === 'publish-caption').props.onChange({ target: { value } }));
    await type('Half a post');
    let stopped = false;
    listeners.get('beforeunload')({ preventDefault() { stopped = true; } });
    assert.equal(stopped, true);
    await type('');
    assert.equal(listeners.has('beforeunload'), false);
  } finally { if (before === undefined) delete globalThis.window; else globalThis.window = before; }
});
