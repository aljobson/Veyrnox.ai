import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, t } from './helpers/publishQaHarness.mjs';
import { inboxPages } from '../app/veyrnox/app/publish/inbox/pages.js';

const nothing = { __esModule: true, default: () => null };
const accounts = (extra = {}) => ({ '../../../../lib/socialConnectClient': { NETWORKS: [{ key: 'instagram', label: 'Instagram' }],
  listSocialAccounts: async () => ({ accounts: [], brandRole: 'owner', inboxEnabled: true, inboxWorkflowsEnabled: true, planTier: 'publish', ...extra }) } });
const shared = { '../BrandSwitcher': nothing, '../NetworkLogo': nothing };
const submit = { preventDefault() {} };
const alerts = (page) => page.nodes().filter((node) => node.props?.role === 'alert').map((node) => page.text(node));

const thread = (id, extra = {}) => ({ id, network: 'instagram', kind: 'message', participant_name: `Fan ${id}`, unread_count: 0, status: 'open', priority: 'normal',
  tags: [], can_reply: true, latest_message_at: '2026-12-20T10:00:00Z', ...extra });

function inboxPage({ read, client = {} }) {
  const real = { threadKey: (row) => row.id, joinPages: (rows, next) => [...rows, ...next] };
  return mount('app/veyrnox/app/publish/inbox/page.js', 'InboxDashboard', { expose: ['InboxDashboard'], mocks: { ...shared, ...accounts(), './InboxAnalytics': nothing,
    './pages': { ...real, inboxPage: read, inboxPages: (filters, shown) => inboxPages(filters, shown, read) },
    '../../../../lib/socialInboxClient': { getSocialInboxThread: async (id) => ({ thread: thread(id), messages: [] }),
      listSocialInboxSuggestions: async () => ({ suggestions: [{ id: 's', status: 'pending', workflow_name: 'Price', suggested_reply: 'From $15' }] }), updateSocialInboxThread: async () => ({}), ...client } } });
}
const listing = (threads, extra = {}) => ({ threads, counts: { all: threads.length }, members: [], tags: [], next_cursor: null, ...extra });
const open = async (page, name) => { await page.act(() => page.nodes().find((node) => node.type === 'button' && page.text(node).includes(name)).props.onClick()); };

test('older conversations are added below the ones on screen', async () => {
  const asked = [];
  const page = inboxPage({ read: async (filters, cursor) => { asked.push(cursor); return cursor ? listing([thread('b')], { counts: { all: 2 } }) : listing([thread('a')], { counts: { all: 2 }, next_cursor: 'next' }); } });
  await page.settle();
  await page.click(t('app.publish.inbox.loadMore'));
  assert.equal(asked.at(-1), 'next');
  assert.ok(page.text().includes('Fan a') && page.text().includes('Fan b'));
  assert.equal(page.buttons(t('app.publish.inbox.loadMore')).length, 0);
});

test('Load more pressed while a new filter is loading never mixes the two lists', async () => {
  const waiting = [];
  const page = inboxPage({ read: (filters, cursor) => (!filters.search ? Promise.resolve(listing([thread('a')], { next_cursor: 'old' }))
    : new Promise((resolve) => { waiting.push(() => resolve(cursor ? listing([thread('y')]) : listing([thread('x')], { next_cursor: 'new' }))); assert.notEqual(cursor, 'old'); })) });
  await page.settle();
  await page.act(() => page.nodes().find((node) => node.props?.['data-testid'] === 'publish-inbox-query').props.onChange({ target: { value: 'zzz' } }));
  await page.act(() => page.nodes().find((node) => node.type === 'form').props.onSubmit(submit));
  await page.click(t('app.publish.inbox.loadMore'));
  for (let i = 0; i < 4; i += 1) { waiting.splice(0).forEach((answer) => answer()); await page.settle(); }
  assert.ok(page.text().includes('Fan x') && page.text().includes('Fan y'));
  assert.ok(!page.text().includes('Fan a'));
});

test('a failed page keeps the conversations on screen', async () => {
  const page = inboxPage({ read: async (filters, cursor) => { if (cursor) throw new Error('down'); return listing([thread('a')], { next_cursor: 'next' }); } });
  await page.settle(); await page.click(t('app.publish.inbox.loadMore'));
  assert.ok(page.text().includes('Fan a'));
  assert.deepEqual(alerts(page), [t('app.publish.inbox.conversationsFailed')]);
});

test('a priority change keeps the suggested replies', async () => {
  const page = inboxPage({ read: async () => listing([thread('a')]) });
  await page.settle(); await open(page, 'Fan a');
  assert.ok(page.text().includes('From $15'));
  const priority = page.nodes().filter((node) => node.type === 'select' && node.props.value === 'normal').at(-1);
  await page.act(() => priority.props.onChange({ target: { value: 'high' } }));
  assert.ok(page.text().includes('From $15'));
});

test('a tag that cannot be saved is explained beside the field and the inbox stays', async () => {
  const saved = [];
  const page = inboxPage({ read: async () => listing([thread('a')]), client: { updateSocialInboxThread: async (...args) => { saved.push(args); } } });
  await page.settle(); await open(page, 'Fan a');
  const field = () => page.nodes().find((node) => node.props?.id === 'tags-a');
  const save = () => page.act(() => page.nodes().find((node) => node.type === 'form' && page.nodes(node).some((child) => child.props?.id === 'tags-a')).props.onSubmit(submit));
  await page.act(() => field().props.onChange({ target: { value: 'x'.repeat(33) } })); await save();
  assert.deepEqual([alerts(page), saved.length, field().props['aria-invalid']], [[t('app.publish.contactProfile.limit')], 0, true]);
  assert.ok(page.text().includes('Fan a'));
  await page.act(() => field().props.onChange({ target: { value: 'VIP!, café' } })); await save();
  assert.deepEqual([alerts(page), saved], [[], [['a', 'tags', { tags: ['vip!', 'café'] }]]]);
});

test('an empty search says nothing matches', async () => {
  const page = inboxPage({ read: async (filters) => listing(filters.search ? [] : [thread('a')]) });
  await page.settle();
  await page.act(() => page.nodes().find((node) => node.props?.['data-testid'] === 'publish-inbox-query').props.onChange({ target: { value: 'zzz' } }));
  await page.act(() => page.nodes().find((node) => node.type === 'form').props.onSubmit(submit));
  assert.ok(page.text().includes(t('app.publish.inbox.noMatches')));
});

const rule = { id: 'r', name: 'Pricing', keyword: 'price', match_mode: 'contains', reply_text: 'From $15', enabled: true };
const workflowPage = (client, extra) => mount('app/veyrnox/app/publish/workflows/page.js', 'WorkflowManager', { expose: ['WorkflowManager'], mocks: { ...shared, ...accounts(extra),
  '../../../../lib/socialInboxClient': { listSocialInboxWorkflows: async () => ({ workflows: [rule], brandRole: 'owner' }), ...client } } });

test('deleting a workflow asks first', async () => {
  const deleted = [];
  const page = workflowPage({ deleteSocialInboxWorkflow: async (id) => { deleted.push(id); } }); await page.settle();
  await page.click(t('app.publish.composer.delete'));
  assert.deepEqual([deleted.length, page.dialog().props.title], [0, 'Delete Pricing?']);
  await page.act(() => page.dialog().props.onCancel()); assert.equal(page.dialog(), undefined);
  await page.click(t('app.publish.composer.delete')); await page.act(() => page.dialog().props.onConfirm());
  assert.deepEqual(deleted, ['r']);
});

test('a keyword list is explained, and a free account is sent to the plan page', async () => {
  const page = workflowPage({ saveSocialInboxWorkflow: async () => { throw Object.assign(new Error('no'), { status: 400, body: { error: 'one_keyword_only' } }); } }); await page.settle();
  await page.act(() => page.nodes().find((node) => node.type === 'form').props.onSubmit(submit));
  assert.deepEqual(alerts(page), [t('app.publish.workflows.keywordOne')]);
  const free = workflowPage({}, { planTier: 'free' }); await free.settle();
  assert.ok(free.nodes().some((node) => node.props?.href === '/app/publish/plan'));
  assert.doesNotMatch(free.text(), /rollout|switch/i);
});

test('saving a contact shows Saved, and more contacts can be loaded', async () => {
  globalThis.window ??= { dispatchEvent() {} };
  Object.assign(globalThis.window, { setTimeout, clearTimeout });
  const contact = (id) => ({ account_id: 'acc', external_id: id, network: 'instagram', name: `Person ${id}`, tags: [], subscription_status: 'unknown', notes: '',
    thread_count: 1, message_count: 1, unread_count: 0, last_active_at: '2026-12-20T10:00:00Z' });
  const page = mount('app/veyrnox/app/publish/contacts/page.js', 'ContactsDashboard', { expose: ['ContactsDashboard'], mocks: { ...shared, ...accounts(), './ContactImportPanel': nothing,
    '../inbox/pages': { contactKey: (row) => row.external_id, joinPages: (rows, next) => [...rows, ...next],
      contactsPage: async (filters, cursor) => cursor ? { contacts: [contact('2')], total: 2, brandRole: 'owner', next_cursor: null } : { contacts: [contact('1')], total: 2, brandRole: 'owner', next_cursor: 'n' } },
    '../../../../lib/socialInboxClient': { updateSocialInboxContact: async () => ({ ok: true }) } } });
  await page.settle(); await new Promise((resolve) => setTimeout(resolve, 20)); await page.settle();
  assert.ok(page.text().includes('Showing 1 of 2'));
  await page.click(t('app.publish.contactProfile.save'));
  assert.ok(page.nodes().some((node) => node.props?.role === 'status' && page.text(node) === t('cinema.socialCinema.saved')));
  await page.click(t('app.publish.inbox.loadMore'));
  assert.ok(page.text().includes('Showing 2 of 2'));
  assert.ok(page.nodes().some((node) => node.props?.role === 'status'));
});
