import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, t } from './helpers/publishQaHarness.mjs';

const nothing = { __esModule: true, default: () => null };
const email = 'sam@example.com';
const team = (extra = {}) => ({ brand_id: 'brand', brand_name: 'My Brand', actor_role: 'manager', members: [
  { user_id: 'm', email: 'boss@example.com', role: 'manager', joined_at: '2026-12-01T00:00:00Z' }, { user_id: 'e', email, role: 'editor', joined_at: '2026-12-01T00:00:00Z' }], invitations: [], ...extra });

function teamPage(data, client = {}) {
  return mount('app/veyrnox/app/publish/team/page.js', 'TeamDashboard', { expose: ['TeamDashboard'], mocks: {
    '../BrandSwitcher': nothing,
    '../../../../lib/socialTeamClient': { listSocialTeam: async () => data, ...client },
  } });
}
const links = (page) => page.nodes().filter((node) => node.props?.href === '/app/publish/plan');

test('a manager is shown as a manager to another manager, who still cannot grant that role', async () => {
  const page = teamPage(team()); await page.settle();
  const select = (label) => page.nodes().find((node) => node.type === 'select' && node.props['aria-label'] === label);
  const values = (node) => page.nodes(node).filter((item) => item.type === 'option').map((item) => item.props.value);
  assert.ok(values(select('Role for boss@example.com')).includes('manager'));
  assert.equal(select('Role for boss@example.com').props.disabled, true);
  assert.equal(values(select(`Role for ${email}`)).includes('manager'), false);
});

test('removing a member asks first', async () => {
  const removed = [];
  const page = teamPage(team(), { changeSocialTeamMember: async (...args) => { removed.push(args); } }); await page.settle();
  await page.click('Remove', 1);
  assert.deepEqual(removed, []);
  assert.equal(page.dialog().props.title, `Remove ${email} from this brand?`);
  await page.act(() => page.dialog().props.onCancel());
  assert.equal(page.dialog(), undefined);
  await page.click('Remove', 1);
  await page.act(() => page.dialog().props.onConfirm());
  assert.deepEqual(removed, [['brand', 'e', 'remove', undefined]]);
});

test('an invitation refused for the plan says so and links to it', async () => {
  const page = teamPage(team({ actor_role: 'owner' }), { inviteSocialTeamMember: async () => { throw Object.assign(new Error('no'), { status: 402, body: { error: 'PLAN_REQUIRED' } }); } });
  await page.settle();
  await page.act(() => page.nodes().find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} }));
  assert.ok(page.text().includes(t('app.publish.team.plan')));
  assert.equal(links(page).length, 1);
});

test('expired invitations and the owner of a shared brand are named, and both fields may be absent', async () => {
  const invitation = { id: 'i', email: 'late@example.com', role: 'viewer', expires_at: '2026-12-01T00:00:00Z', url: 'https://example.com' };
  const page = teamPage(team({ owner_email: 'owner@example.com', invitations: [{ ...invitation, expired: true }] })); await page.settle();
  assert.ok(page.text().includes('My Brand (owner@example.com)') && page.text().includes('viewer · Expired'));
  assert.equal(page.buttons('Copy link').length, 0);
  const plain = teamPage(team({ invitations: [invitation] })); await plain.settle();
  assert.doesNotMatch(plain.text(), /Expired|undefined|\(\)/);
  assert.equal(plain.buttons('Copy link').length, 1);
});

test('the brand switcher tells brands with the same label apart', async () => {
  const brands = [{ id: 'a', label: 'My Brand', role: 'owner', owner_email: 'me@example.com' }, { id: 'b', label: 'My Brand', role: 'viewer', owner_email: 'owner@example.com' }, { id: 'c', label: 'Old', role: 'viewer' }];
  const page = mount('app/veyrnox/app/publish/BrandSwitcher.jsx', 'default', { mocks: { '../../../lib/socialBrandClient.js': { listSocialBrands: async () => ({ brands }), getSelectedSocialBrand: () => 'a', setSelectedSocialBrand() {} } } });
  await page.settle();
  assert.deepEqual(page.nodes().filter((node) => node.type === 'option').map((node) => page.text(node)), ['My Brand · owner', 'My Brand (owner@example.com) · viewer', 'Old · viewer']);
});

test('switching brand with a half-written post asks first and changes nothing until confirmed', async () => {
  let unsaved = true; const chosen = [], had = globalThis.window; let reloads = 0;
  globalThis.window = { location: { reload() { reloads += 1; } } };
  const page = mount('app/veyrnox/app/publish/BrandSwitcher.jsx', 'default', { mocks: {
    './unsavedPost.js': { hasUnsavedPost: () => unsaved, setUnsavedPost: (value) => { unsaved = value; } },
    '../../../lib/socialBrandClient.js': { listSocialBrands: async () => ({ brands: [{ id: 'a', label: 'A', role: 'owner' }, { id: 'b', label: 'B', role: 'manager' }] }),
      getSelectedSocialBrand: () => 'a', setSelectedSocialBrand: (id) => chosen.push(id) } } });
  await page.settle();
  const select = () => page.nodes().find((node) => node.type === 'select');
  const pick = () => page.act(() => select().props.onChange({ target: { value: 'b' } }));
  await pick(); await page.act(() => page.dialog().props.onCancel());
  assert.deepEqual([chosen, reloads, select().props.value, page.dialog()], [[], 0, 'a', undefined]);
  await pick(); await page.act(() => page.dialog().props.onConfirm());
  assert.deepEqual([chosen, reloads, unsaved], [['b'], 1, false]);
  globalThis.window = had;
});

function queuesPage(client = {}) {
  return mount('app/veyrnox/app/publish/queues/page.js', 'Queues', { expose: ['Queues'], mocks: {
    '../BrandSwitcher': nothing, '../../../_components/Main': { Main: 'main' },
    '../../../../lib/socialConnectClient': { listSocialAccounts: async () => ({ brandRole: 'owner', accounts: [{ id: 'a', status: 'active', network: 'instagram', display_name: 'A' }] }) },
    '../../../../lib/socialQueuesClient': { listSocialQueues: async () => ({ queues: [{ id: 'q', name: 'Daily', timezone: 'UTC', enabled: true, account_ids: ['a'], slots: [{ weekday: 1, minute: 540 }] }] }), ...client },
  } });
}
const open = (page) => page.act(() => page.nodes().find((node) => node.type === 'button' && page.text(node).startsWith('Daily')).props.onClick());

test('a free account is told queues need the plan, not to check its connection', async () => {
  const page = queuesPage({ listSocialQueues: async () => { throw Object.assign(new Error('no'), { status: 402 }); } }); await page.settle();
  assert.ok(page.text().includes(t('app.publish.queues.plan')));
  assert.equal(links(page).length, 1);
  assert.doesNotMatch(page.text(), /Check your connection|Your queues|Create queue/);
});

test('an unknown timezone is named before saving, and a known one is sent under its exact name', async () => {
  const sent = [];
  const page = queuesPage({ saveSocialQueue: async (body) => { sent.push(body); return { queue_id: 'q' }; } }); await page.settle(); await open(page);
  const zone = (value) => page.act(() => page.nodes().find((node) => node.type === 'input' && node.props.maxLength === 64).props.onChange({ target: { value } }));
  for (const value of ['Mars/Phobos', '+05:00', '']) {
    await zone(value); await page.click('Save queue');
    assert.ok(page.text().includes(t('app.publish.queues.timezoneInvalid')), value);
  }
  assert.deepEqual(sent, []);
  await zone(' europe/london '); await page.click('Save queue');
  assert.equal(sent[0].timezone, 'Europe/London');
});

test('deleting a queue asks first', async () => {
  const deleted = [];
  const page = queuesPage({ deleteSocialQueue: async (id) => { deleted.push(id); } }); await page.settle(); await open(page);
  await page.click('Delete queue');
  assert.deepEqual(deleted, []);
  assert.equal(page.dialog().props.title, 'Delete Daily?');
  await page.act(() => page.dialog().props.onConfirm());
  assert.deepEqual(deleted, ['q']);
});
