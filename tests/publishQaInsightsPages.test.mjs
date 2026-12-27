import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mount, t } from './helpers/publishQaHarness.mjs';
import uploads from '../lib/i18n/messages/app/en/publish-uploads.mjs';

globalThis.requestAnimationFrame ??= (run) => setImmediate(run);
globalThis.cancelAnimationFrame ??= clearImmediate;
const nothing = { __esModule: true, default: () => null };
const main = { '../BrandSwitcher': nothing, '../../../_components/Main': { Main: 'main' } };
const refuse = (status, error) => async () => { throw Object.assign(new Error('no'), { status, code: error, body: { error } }); };
const plan = refuse(402, 'publish_plan_required');
const planLinks = (page) => page.nodes().filter((node) => node.props?.href === '/app/publish/plan').length;
const field = (page, match) => page.nodes().find((node) => ['input', 'select', 'textarea'].includes(node.type) && Object.entries(match).every(([key, value]) => node.props[key] === value));
const type = (page, match, value) => page.act(() => field(page, match).props.onChange({ target: { value } }));
const submit = (page) => page.act(() => page.nodes().find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} }));

const feed = { id: 'f', name: 'News', feed_url: 'https://example.com/f', queue_id: 'q', queue_name: 'Daily', caption_template: '{{title}}', refresh_interval_minutes: 60, enabled: true, auto_schedule: true, last_error: 'no_text_accounts', items: [{ id: 'i', title: 'One', link: 'https://example.com/1', status: 'skipped' }] };
const autolistsPage = (client = {}) => mount('app/veyrnox/app/publish/autolists/page.js', 'Autolists', { expose: ['Autolists'], mocks: { ...main,
  '../../../../lib/socialAutolistsClient': { listSocialAutolists: async () => ({ autolists: [feed], brandRole: 'owner' }), ...client },
  '../../../../lib/socialQueuesClient': { listSocialQueues: async () => ({ queues: [{ id: 'q', name: 'Daily', enabled: true }] }) } } });
const openFeed = (page) => page.act(() => page.nodes().find((node) => node.type === 'button' && page.text(node).startsWith('News')).props.onClick());

test('deleting an autolist asks first', async () => {
  const deleted = [];
  const page = autolistsPage({ deleteSocialAutolist: async (id) => { deleted.push(id); } }); await page.settle(); await openFeed(page);
  await page.click('Delete Autolist');
  assert.deepEqual(deleted, []); assert.equal(page.dialog().props.title, 'Delete News?');
  await page.act(() => page.dialog().props.onCancel()); assert.equal(page.dialog(), undefined);
  await page.click('Delete Autolist'); await page.act(() => page.dialog().props.onConfirm());
  assert.deepEqual(deleted, ['f']);
});

test('a refused feed address says what is accepted, and feed limits are explained', async () => {
  const page = autolistsPage({ saveSocialAutolist: refuse(400, 'invalid_feed_url') }); await page.settle();
  assert.ok(page.text().includes(t('app.publish.autolists.textOnlyHelp')));
  assert.ok(page.text().includes('This queue only has networks that need a picture.'));
  await openFeed(page); assert.ok(page.text().includes('not posted'));
  await page.click('Save Autolist');
  assert.ok(page.text().includes('Enter a public address that starts with https://'));
  assert.equal(page.buttons('Try again').length, 0);
});

test('a failed feed refresh is told in words, never as the stored code', async () => {
  for (const [code, key] of [['feed_http_error', 'feed_http_error'], ['empty_feed', 'unreadable']]) {
    const page = autolistsPage({ listSocialAutolists: async () => ({ autolists: [{ ...feed, last_error: code }], brandRole: 'owner' }) }); await page.settle();
    assert.ok(page.text().includes(t(`app.publish.autolists.error.${key}`))); assert.ok(!page.text().includes(code.replaceAll('_', ' ')));
  }
});

test('autolists tell a free account about the plan', async () => {
  const page = autolistsPage({ listSocialAutolists: plan }); await page.settle();
  assert.ok(page.text().includes(t('app.publish.autolists.plan'))); assert.equal(planLinks(page), 1);
  assert.doesNotMatch(page.text(), /Check your connection|Your Autolists|Connect a feed/);
});

const saved = { id: 'r', name: 'Weekly', account_id: null, range_days: 30, compare_previous: true, include_content: true, report_title: '', accent_color: '#38bdf8', delivery_cadence: 'weekly', delivery_recipients: ['a@qa.example', 'b@qa.example'], delivery_format: 'pdf' };
const reportsPage = (client = {}, role = 'owner') => mount('app/veyrnox/app/publish/reports/page.js', 'ReportTemplates', { expose: ['ReportTemplates'], mocks: { ...main,
  '../../../../lib/socialConnectClient': { NETWORKS: [], listSocialAccounts: async () => ({ accounts: [], brandRole: role }) },
  '../../../../lib/socialReportsClient': { listSocialReportTemplates: async () => ({ templates: [saved], brandRole: role, scheduledReportsEnabled: true, reportDeliveryEnabled: true }), ...client } } });
const recipients = { 'aria-label': 'Email recipients' };

test('two report recipients can be typed, and both are saved', async () => {
  const sent = [];
  const page = reportsPage({ saveSocialReportTemplate: async (body) => { sent.push(body); } }); await page.settle();
  await type(page, { 'aria-label': 'Automatic run' }, 'weekly');
  let typed = '';
  for (const letter of 'a@qa.example, b@qa.example') { typed = field(page, recipients).props.value + letter; await type(page, recipients, typed); }
  assert.equal(field(page, recipients).props.value, 'a@qa.example, b@qa.example');
  await submit(page);
  assert.deepEqual(sent[0].deliveryRecipients, ['a@qa.example', 'b@qa.example']);
  assert.equal(field(page, recipients), undefined);
  await page.click('Edit'); assert.equal(field(page, recipients).props.value, 'a@qa.example, b@qa.example');
});

test('a wrong recipient is named and nothing is sent', async () => {
  const sent = [];
  const page = reportsPage({ saveSocialReportTemplate: async (body) => { sent.push(body); } }); await page.settle(); await page.click('Edit');
  await type(page, recipients, 'a@qa.example, bad-address'); await submit(page);
  assert.ok(page.text().includes('These are not valid email addresses: bad-address.')); assert.deepEqual(sent, []);
  await type(page, { 'aria-label': 'Automatic run' }, 'manual'); await submit(page);
  assert.deepEqual(sent[0].deliveryRecipients, ['a@qa.example']);
});

test('server refusals of recipients and the reply address are explained', async () => {
  for (const [code, words] of [['invalid_recipients', 'between 1 and 10 email recipients'], ['invalid_reply_to', 'reply-to address is not a valid']]) {
    const page = reportsPage({ saveSocialReportTemplate: refuse(400, code) }); await page.settle(); await submit(page);
    assert.ok(page.text().includes(words), page.text());
  }
});

test('a report says it is saved only once the list shows the new version', async () => {
  let release; const reload = new Promise((done) => { release = done; }); let loads = 0;
  const saved = (title) => ({ brandRole: 'owner', templates: [{ id: 'r', name: 'Weekly', range_days: 30, accent_color: '#38bdf8', report_title: title, delivery_cadence: 'manual' }] });
  const page = reportsPage({ saveSocialReportTemplate: async () => {}, listSocialReportTemplates: async () => { loads += 1; if (loads === 1) return saved('Old title'); await reload; return saved('New title'); } });
  await page.settle(); await page.click('Edit');
  const link = () => page.nodes().find((node) => String(node.props?.href).includes('/analytics?')).props.href;
  const saving = submit(page); await page.settle();
  assert.ok(!page.text().includes(t('app.publish.reports.saved'))); assert.match(link(), /Old\+title/);
  release(); await saving; await page.settle();
  assert.ok(page.text().includes(t('app.publish.reports.saved'))); assert.match(link(), /New\+title/);
});

test('reports tell a free account about the plan and never invent a role', async () => {
  const page = reportsPage({ listSocialReportTemplates: plan }); await page.settle();
  assert.ok(page.text().includes(t('app.publish.reports.planRequired'))); assert.equal(planLinks(page), 1);
  assert.doesNotMatch(page.text(), /viewer role|Check your connection|No report templates/);
  const offline = reportsPage({ listSocialReportTemplates: refuse(502, 'internal') }); await offline.settle();
  assert.match(offline.text(), /Check your connection/); assert.doesNotMatch(offline.text(), /viewer role|No report templates/);
  assert.equal(offline.buttons('Try again').length, 1);
  const viewer = reportsPage({}, 'viewer'); await viewer.settle(); assert.match(viewer.text(), /viewer role can run saved reports/);
});

const developerPage = (client = {}) => mount('app/veyrnox/app/publish/developer/page.js', 'DeveloperPanels', { expose: ['DeveloperPanels'], mocks: { ...main,
  '../../../../lib/socialDeveloperClient': { listSocialApiKeys: async () => ({ keys: [] }), listSocialApiLogs: async () => ({ logs: [] }), listSocialWebhooks: async () => ({ endpoints: [], deliveries: [] }), ...client } } });
const all = (fail) => ({ listSocialApiKeys: fail, listSocialApiLogs: fail, listSocialWebhooks: fail });
const forms = (page) => page.nodes().filter((node) => node.type === 'form').length;

test('developer tools show no form to a role or plan that cannot use them', async () => {
  const editor = developerPage(all(refuse(403, 'brand_role_forbidden'))); await editor.settle();
  assert.equal(editor.text(), t('app.publish.developer.roleHelp')); assert.equal(forms(editor), 0);
  const free = developerPage(all(plan)); await free.settle();
  assert.ok(free.text().includes(t('app.publish.developer.keysPlan'))); assert.equal(planLinks(free), 1); assert.equal(forms(free), 0);
  const owner = developerPage(); await owner.settle(); assert.equal(forms(owner), 3);
});

test('the all-accounts analytics error can be retried', async () => {
  let down = true;
  const accounts = ['a', 'b'].map((id) => ({ id, network: 'instagram', display_name: id, status: 'active' }));
  const page = mount('app/veyrnox/app/publish/analytics/page.js', 'PortfolioAnalytics', { expose: ['PortfolioAnalytics'], props: { accounts, range: { from: '2026-12-01', to: '2026-12-26' }, comparisonRange: null, includeContent: true },
    mocks: { ...main, '../../../../lib/socialAnalyticsClient': { getSocialAnalytics: async () => { if (down) throw new Error('502'); return { sync: {}, evolution: [], posts: [] }; } } } });
  await page.settle();
  assert.ok(page.text().includes(t('app.publish.analytics.accountsFailed')));
  down = false; await page.click('Try again');
  assert.equal(page.text().includes(t('app.publish.analytics.accountsFailed')), false);
  assert.ok(page.nodes().some((node) => node.type === 'table'));
});

test('the calendar title can break on a phone, and read only is explained', () => {
  const source = readFileSync(new URL('../app/veyrnox/app/publish/calendar/page.js', import.meta.url), 'utf8');
  assert.match(source, /<h1 data-testid="publish-calendar-title" className="[^"]*break-words/);
  assert.match(source, /'app\.publish\.calendar\.readOnlyNow' : 'app\.publish\.calendar\.readOnlyRole'/);
});

test('the upload panel is translated in every other language', async () => {
  const keys = Object.keys(uploads);
  assert.ok(keys.length > 30);
  const same = { de: ['video'], es: [], fr: ['image'] };
  for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const { default: catalog } = await import(`../lib/i18n/messages/app/${locale}/publish-uploads.mjs`);
    assert.match(readFileSync(new URL(`../lib/i18n/messages/app/${locale}.mjs`, import.meta.url), 'utf8'), /\.\.\.publish_uploads,/);
    const english = keys.filter((key) => !catalog[key] || catalog[key] === uploads[key] && !(same[locale] || []).includes(key.split('.').at(-1)));
    assert.deepEqual(english, [], locale);
  }
});
