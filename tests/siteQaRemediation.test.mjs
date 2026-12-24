import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('mobile Studio has a compact model picker and a visible cost action', () => {
  const src = readCreateSource();
  assert.match(src, /<CreateControlMenu assistantTarget="create.models"/);
  assert.match(src, /'data-testid': 'create-model-chip'/);
  assert.match(src, /onClick=\{\(\) => chooseModel\(m.id\)\}/);
  assert.match(src, /number\(m.credits\)/);
  assert.match(src, /fixed inset-x-0 bottom-0 max-h-\[80svh\]/);
  assert.match(src, /sticky bottom-3[\s\S]*lg:static/);
});

test('the Explore promotion image is responsive and waits until it is near', () => {
  const src = read('app/veyrnox/app/page.js');
  assert.match(src, /oddling-body-chaos\.webp[\s\S]*loading="lazy"[\s\S]*sizes="\(max-width: 1023px\) 100vw, 55vw"/);
});

test('Publish failures lead to recovery and calendar loading has a ceiling', () => {
  const analytics = read('app/veyrnox/app/publish/analytics/page.js');
  assert.match(analytics, /data-testid="publish-analytics-reconnect" href="\/app\/publish"/);
  const calendar = read('app/veyrnox/app/publish/calendar/page.js');
  const calendarClient = read('app/lib/calendarClient.js');
  assert.match(calendarClient, /CALENDAR_REQUEST_TIMEOUT_MS\s*=\s*8000/);
  assert.match(calendarClient, /setTimeout\([\s\S]*controller\.abort\(\)[\s\S]*timedOutError\(\)[\s\S]*budget\)/);
  assert.match(calendarClient, /clearTimeout\(timer\)/);
  assert.match(calendar, /err\?\.code==='request_timeout'\?t\("app\.publish\.calendar\.timeout"\)/);
  assert.match(calendar, /return\(\)=>\{active=false;loadController\.abort\(\);moreController\.current\?\.abort\(\);moreController\.current=null;\};/);
});

test('Video Agent owns descriptive no-index metadata', async () => {
  const { generateMetadata } = fixture('en', '/app/video-agent').load('app/veyrnox/app/video-agent/layout.js');
  const metadata = await generateMetadata();
  assert.equal(metadata.title, 'Video Agent');
  assert.equal(metadata.description, 'Turn a creative brief into a planned, credit-priced video workflow with Veyrnox.ai.');
  assert.deepEqual(metadata.alternates, { canonical: '/app/video-agent' });
  assert.deepEqual(metadata.robots, { index: false, follow: false });
});

test('support and back to top sit in the page, not over it', () => {
  const src = read('app/veyrnox/_components/SiteChrome.js');
  assert.doesNotMatch(src, /data-site-actions|mailto:|fixed right-/);
  // Support is a link in the help panel and the page menu; the label is catalog text (ADR-0107).
  assert.match(read('app/veyrnox/_components/MascotAssistant.jsx'), /data-help-contact[^>]*>\{t\('chrome\.contactTitle'\)\}/);
  assert.match(read('app/veyrnox/_sections/footer.js'), /data-back-to-top[^>]*>\{t\('chrome\.backToTop'\)\}/);
});

test('sitemap entries do not pretend every page changed on every request', () => {
  const src = read('app/sitemap.js');
  assert.doesNotMatch(src, /lastModified: now|const now = new Date/);
});

test('Reticle layout state is observable as the UI moves', () => {
  const src = read('app/reticle-dev.jsx');
  assert.match(src, /registerStore\('veyLayout', readVeyLayout, subscribeVeyLayout\)/);
  assert.match(src, /new MutationObserver\(schedule\)/);
  assert.match(src, /storageNoticeOpen:/);
  assert.match(src, /siteActionsOverlap:/);
});
