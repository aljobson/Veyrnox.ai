import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, t } from './helpers/publishQaHarness.mjs';
import { accessNoticeKey } from '../app/veyrnox/_lib/publishPresentation.js';

const page = 'app/veyrnox/app/publish/page.js';
const nothing = { __esModule: true, default: () => null };
const DAY = 86400000;

test('only accounts that cannot renew themselves get an access notice', () => {
  const now = Date.parse('2026-12-26T00:00:00Z');
  const key = (network, days) => accessNoticeKey({ network, token_expires_at: days === null ? null : new Date(now + days * DAY).toISOString() }, now);
  for (const network of ['tiktok', 'bluesky', 'twitter', 'youtube', 'pinterest', 'gmb', 'twitch', 'facebook']) assert.equal(key(network, 0.05), null, network);
  for (const network of ['instagram', 'linkedin']) {
    assert.equal(key(network, 10), 'app.publish.accessEnds');
    assert.equal(key(network, 55), null);
    assert.equal(key(network, -1), 'app.publish.accessEnded');
    assert.equal(key(network, null), null);
  }
  assert.equal(key('threads', 1), null);
  assert.equal(key('threads', -1), 'app.publish.accessEnded');
});

test('the brand kit and the controls below it have different keys', async () => {
  const before = globalThis.window;
  globalThis.window = { location: { search: '' } };
  try {
    const whole = mount(page, 'default', { mocks: {
      './BrandSwitcher': nothing, './BrandKitCard': nothing, '../../_components/PublishingWinsPanel': { PublishingWinsPanel: () => null },
      '../../_components/Main': { Main: 'main' }, '../../_components/BrandName': { BrandName: () => null }, './Composer': {}, './DraftReview': {}, './ApprovalRequests': {},
      '../../../lib/socialConnectClient': { NETWORKS: [], CATALOGUE_NETWORKS: [], listSocialAccounts: () => new Promise(() => {}) },
    } });
    await whole.settle();
    const keys = whole.nodes().find((node) => node.type === 'main').props.children.map((child) => child?.key).filter(Boolean);
    assert.equal(keys.length, 2);
    assert.equal(new Set(keys).size, 2);
  } finally { if (before === undefined) delete globalThis.window; else globalThis.window = before; }
});

test('disconnecting names the account and refreshes the post list', async () => {
  const disconnected = [];
  const accounts = [{ id: 'one', network: 'instagram', display_name: 'Shop', status: 'active' }, { id: 'two', network: 'linkedin', display_name: 'Studio', status: 'active' }];
  const controls = mount(page, 'PublishControls', { expose: ['PublishControls'], mocks: {
    './Composer': { Composer: () => null, ScheduledPosts: 'scheduled-posts' }, './DraftReview': { DraftReview: () => null }, './ApprovalRequests': { ApprovalRequests: () => null }, './BlueskyConnect': nothing,
    '../../../lib/socialConnectClient': { NETWORKS: [{ key: 'instagram', label: 'Instagram' }, { key: 'linkedin', label: 'LinkedIn' }], CATALOGUE_NETWORKS: [],
      listSocialAccounts: async () => ({ accounts }), disconnectSocialAccount: async (id) => { disconnected.push(id); } },
  } });
  await controls.settle();
  const token = () => controls.nodes().find((node) => node.type === 'scheduled-posts').props.refreshToken;
  assert.deepEqual(controls.buttons('Disconnect').map((node) => node.props['aria-label']), ['Disconnect Shop (Instagram)', 'Disconnect Studio (LinkedIn)']);
  const before = token();
  await controls.click('Disconnect');
  await controls.act(() => controls.dialog().props.onConfirm());
  assert.deepEqual(disconnected, ['one']);
  assert.notEqual(token(), before);
});

test('the reviewer note is shown under the request', async () => {
  const requests = [{ id: 'r', policy: 'all', status: 'rejected', scheduled_at: '2026-12-26T00:00:00Z', reviewers: [{ id: 'a', email: 'a@example.com', decision: 'rejected', comment: 'Wrong logo' }, { id: 'b', email: 'b@example.com', decision: 'pending', comment: null }] }];
  const list = mount('app/veyrnox/app/publish/ApprovalRequests.js', 'ApprovalRequests', { mocks: { '../../../lib/socialPostsClient.js': { listSocialApprovals: async () => ({ requests }) } } });
  await list.settle();
  assert.equal(list.text().split('Note from reviewer: ').length, 2);
  assert.ok(list.text().includes('Note from reviewer: Wrong logo'));
});

function review(drafts, client = {}) {
  return mount('app/veyrnox/app/publish/DraftReview.js', 'DraftReview', { mocks: {
    '../../_lib/gateway.js': { gatewayFetch: async () => ({}) },
    '../../../lib/socialPostsClient.js': { listSocialDrafts: async () => ({ drafts }), ...client },
  } });
}
const draft = (id, extra = {}) => ({ id, draft_batch_id: 'batch', scheduled_at: '2026-12-27T00:00:00Z', networks: [], media: [], ...extra });

test('discarding one draft or a batch asks first', async () => {
  const discarded = [];
  const list = review([draft('one'), draft('two')], { discardDrafts: async (...args) => { discarded.push(args); return {}; } });
  await list.settle();
  await list.click('Discard');
  assert.deepEqual(discarded, []);
  await list.act(() => list.dialog().props.onCancel());
  await list.click('Discard');
  await list.act(() => list.dialog().props.onConfirm());
  await list.click('Discard all');
  assert.equal(list.dialog().props.title, 'Discard every draft in this batch?');
  await list.act(() => list.dialog().props.onConfirm());
  assert.deepEqual(discarded, [['batch', 'one'], ['batch', undefined]]);
});

test('a batch waiting for reviewers cannot be approved but can be discarded', async () => {
  const waiting = t('app.publish.drafts.awaitingReview');
  const all = review([draft('one', { awaiting_review: true }), draft('two', { awaiting_review: true })]); await all.settle();
  assert.equal(all.nodes().some((node) => node.type === 'button' && all.text(node).startsWith('Approve')), false);
  assert.ok(all.text().includes(waiting));
  assert.equal(all.buttons('Discard all').length, 1);
  const mixed = review([draft('one', { awaiting_review: true }), draft('two')]); await mixed.settle();
  assert.equal(mixed.buttons('Approve 1').length, 1);
  const stale = review([draft('one')], { approveDraftBatch: async () => { throw Object.assign(new Error('no'), { status: 409, body: { error: 'awaiting_review' } }); } });
  await stale.settle();
  assert.equal(stale.text().includes(waiting), false);
  await stale.click('Approve 1');
  assert.ok(stale.text().includes(waiting));
});

test('activity names the network an account was connected to', async () => {
  const event = (id, action, detail) => ({ id, source: 'publish', action, detail, actor_email: 'a@example.com', created_at: '2026-12-26T00:00:00Z' });
  const log = mount('app/veyrnox/app/publish/activity/page.js', 'Activity', { expose: ['Activity'], mocks: { '../BrandSwitcher': nothing,
    '../../../../lib/socialActivityClient': { listSocialActivity: async () => ({ events: [event('1', 'connect', { network: 'instagram' }), event('2', 'reconnect', { network: 'twitter' }), event('3', 'disconnect', { network: 'instagram' }), event('4', 'invited')] }) } } });
  await log.settle();
  for (const line of ['Connected an account · Instagram', 'Reconnected an account · X', 'Disconnected an account · Instagram']) assert.ok(log.text().includes(line), line);
  assert.ok(log.nodes().some((node) => log.text(node) === 'Invited a team member'));
});

test('a Bluesky handle typed with @ connects', async () => {
  const sent = [];
  const form = mount('app/veyrnox/app/publish/BlueskyConnect.js', 'default', { props: { onConnected() {} }, mocks: { '../../../lib/socialConnectClient.js': { connectBluesky: async (handle) => { sent.push(handle); } } } });
  await form.settle();
  await form.act(() => form.nodes().find((node) => node.type === 'input').props.onChange({ target: { value: ' @name.bsky.social ' } }));
  await form.act(() => form.nodes().find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} }));
  assert.deepEqual(sent, ['name.bsky.social']);
});

for (const code of ['no_token', 'unauthenticated']) test(`returning from a network signed out says so: ${code}`, async () => {
  const before = globalThis.window, log = console.error;
  globalThis.window = { location: { href: 'https://veyrnox.test/social/connect/callback/facebook?code=c&state=s' } };
  console.error = () => {};
  try {
    const callback = mount('app/social/connect/callback/[network]/page.js', 'default', { mocks: {
      '../../../../veyrnox/_components/Main.js': { Main: 'main' },
      '../../../../lib/socialConnectClient.js': { NETWORKS: [{ key: 'facebook', label: 'Facebook' }], completeNetworkConnect: async () => ({ ok: false, code }) },
    } });
    await callback.settle();
    assert.ok(callback.text().includes(t('social.connect.signedOut')), callback.text());
  } finally { console.error = log; if (before === undefined) delete globalThis.window; else globalThis.window = before; }
});
