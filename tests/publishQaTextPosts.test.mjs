import test from 'node:test';
import assert from 'node:assert/strict';
import { isTextPost } from '../lib/social/textPost.js';
import * as facebook from '../packages/adapters/social/facebook.js';
import * as threads from '../packages/adapters/social/threads.js';
import * as bluesky from '../packages/adapters/social/bluesky.js';
import * as gmb from '../packages/adapters/social/gmb.js';
import { publishPost as publishX } from '../packages/adapters/social/twitter.js';
import { publishPost as publishLinkedin } from '../packages/adapters/social/linkedin.js';

const caption = 'Café news 🎉\nhttps://example.com/post?id=1';
const recorder = (body, headers = {}) => {
    const calls = [];
    const fetcher = async (url, init = {}) => {
        calls.push({ url: String(url), body: String(init.body ?? '') });
        return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
    };
    return { calls, fetcher };
};

test('only a post that never had media, on a network that takes text, is a text post', () => {
    assert.equal(isTextPost({ network: 'twitter', media_type: null, media: [] }), true);
    assert.equal(isTextPost({ network: 'instagram', media_type: null, media: [] }), false);
    assert.equal(isTextPost({ network: 'twitter', media_type: null }), false, 'a claim that does not say is not guessed at');
    assert.equal(isTextPost({ network: 'twitter', media_type: 'image', media: [{ media_type: 'image', r2_key: null }] }), false, 'an image that went missing still fails');
});

test('X sends the words with no media field', async () => {
    const { calls, fetcher } = recorder({ data: { id: '9' } });
    assert.equal((await publishX('t', { caption, mediaType: 'text' }, fetcher)).platformPostId, '9');
    assert.equal(calls.length, 1);
    assert.deepEqual(JSON.parse(calls[0].body), { text: caption });
});

test('LinkedIn sends the words with no content field', async () => {
    const { calls, fetcher } = recorder({}, { 'x-restli-id': 'urn:li:share:9' });
    await publishLinkedin('t', { externalAccountId: 'a', caption, mediaType: 'text' }, fetcher);
    assert.equal(calls.length, 1);
    const sent = JSON.parse(calls[0].body);
    assert.equal(sent.commentary, caption);
    assert.equal('content' in sent, false);
});

test('Facebook posts to the Page feed', async () => {
    const { calls, fetcher } = recorder({ id: '1_2' });
    assert.equal((await facebook.publishPost('t', { externalAccountId: '1', caption, mediaType: 'text' }, fetcher)).platformPostId, '1_2');
    assert.match(calls[0].url, /\/1\/feed$/);
    assert.equal(new URLSearchParams(calls[0].body).get('message'), caption);
});

test('Threads makes a text container', async () => {
    const { calls, fetcher } = recorder({ id: '77' });
    const step = await threads.publishStep('t', { externalAccountId: '1', caption, mediaType: 'text' }, fetcher);
    assert.equal(step.providerState.container_id, '77');
    const sent = new URLSearchParams(calls[0].body);
    assert.equal(sent.get('media_type'), 'TEXT');
    assert.equal(sent.has('image_url'), false);
});

test('Google Business sends an update with no media', async () => {
    const { calls, fetcher } = recorder({ name: 'accounts/1/locations/2/localPosts/3', state: 'LIVE' });
    await gmb.publishPost('t', { externalAccountId: 'accounts/1/locations/2', caption, mediaType: 'text' }, fetcher);
    assert.equal('media' in JSON.parse(calls[0].body), false);
});

test('Bluesky marks the link by its byte position, so it can be clicked', () => {
    const [facet] = bluesky.linkFacets(caption);
    const bytes = new TextEncoder().encode(caption);
    const { byteStart, byteEnd } = facet.index;
    assert.equal(new TextDecoder().decode(bytes.slice(byteStart, byteEnd)), 'https://example.com/post?id=1');
    assert.equal(facet.features[0].uri, 'https://example.com/post?id=1');
    assert.deepEqual(bluesky.linkFacets('no link'), []);
});

test('the marker runs before the post is sent', async () => {
    const order = [];
    await publishX('t', { caption, mediaType: 'text' }, async () => { order.push('sent'); return Response.json({ data: { id: '1' } }); }, async () => { order.push('marked'); });
    assert.deepEqual(order, ['marked', 'sent']);
});
