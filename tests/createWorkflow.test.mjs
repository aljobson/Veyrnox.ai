import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Start creating replaces Audio with AI Social Streaming', () => {
  const home = read('app/veyrnox/app/page.js');
  assert.match(home, /key === 'social'[\s\S]*href="\/social-cinema"[\s\S]*label=\{t\('label\.Social Cinema'\)\}/);
  assert.doesNotMatch(home, /key === 'audio'[\s\S]*href="\/app\/audio"/);
});

test('finished AI music videos expose an explicit opt-in handoff on web and mobile', () => {
  const web = read('app/veyrnox/_components/music/video/VideoClip.jsx');
  const mobile = read('apps/mobile/src/components/music/video/VideoClip.tsx');
  assert.match(web, /data-testid="music-video-stream-opt-in"[\s\S]*Post to AI Social Streaming/);
  assert.match(web, /Nothing appears in AI Social Streaming until you opt in/);
  // UAT L-4: the link only shows while the creator workspace is open (Cinema preview), not as a dead end.
  assert.match(web, /const cinemaOpen = useCinemaPreview\(\);/);
  assert.match(web, /\{cinemaOpen \? <div data-testid="music-video-stream-box"[\s\S]*data-testid="music-video-stream-opt-in"[\s\S]*<\/div> : null\}/);
  assert.ok(web.indexOf('useCinemaPreview()') < web.indexOf('if (deleted) return'), 'the hook runs before any early return');
  assert.match(mobile, /href="\/cinema\/creator\?kind=music-video"[\s\S]*app\.music\.video\.publish\.action/);
  assert.match(mobile, /app\.music\.video\.publish\.help/);
  const mobileEnglish = read('apps/mobile/src/lib/i18n/messages/en/app.ts');
  assert.match(mobileEnglish, /'app\.music\.video\.publish\.action': 'Post to AI Social Streaming'/);
  assert.match(mobileEnglish, /'app\.music\.video\.publish\.help': 'Nothing appears in AI Social Streaming until you opt in/);
});

test('AI Social Streaming separates published Cinema, Music Videos and Songs', () => {
  const web = read('app/veyrnox/social-cinema/SocialCinema.js');
  const catalog = read('lib/i18n/messages/en.mjs');
  const discovery = read('app/veyrnox/social-cinema/CinemaDiscovery.js');
  const mobile = read('apps/mobile/src/components/cinema/CinemaHome.tsx');
  const migration = read('packages/db/schema/supabase/0660_ai_social_streaming.sql');
  for (const [key, label] of [['cinema', 'AI Cinema'], ['videos', 'AI Music Videos'], ['songs', 'AI Songs']]) {
    assert.match(web, new RegExp(`streaming\\.tab\\.${key}`));
    assert.match(catalog, new RegExp(`"streaming\\.tab\\.${key}": "${label}"`));
    assert.match(mobile, new RegExp(label.replace(/ /g, '\\s*') + '|cinemaBrowse\\.stream'));
  }
  assert.match(web, /MusicBestOf emptyMessage=/);
  assert.match(web, /fixedCategory="music-video"/);
  assert.match(discovery, /fixedCategory/);
  assert.match(migration, /'music-video', 'Music video'/);
  assert.match(read('lib/cinema/domain.js'), /\['music-video', 'Music video'\]/);
  assert.match(read('app/veyrnox/social-cinema/creator/CreatorWorkspace.js'), /categories: initialKind === 'music-video' \? \['music-video'\]/);
});

test('AI Social Streaming is the canonical product label on web and mobile', () => {
  assert.match(read('lib/i18n/messages/en.mjs'), /'label\.Social Cinema': 'AI Social Streaming'/);
  assert.match(read('apps/mobile/src/lib/i18n/messages/en/menu.ts'), /'menu\.cinema': 'AI Social Streaming'/);
});

test('Create presents the complete media workflow with separate destinations', () => {
  const page = readCreateSource();
  const workflow = read('app/veyrnox/_components/CreateGoalPicker.js');
  const catalog = read('lib/i18n/messages/app/en/create.mjs');
  assert.match(page, /<CreateGoalPicker goal=\{goal\} onChange=\{pickGoal\}/);
  assert.match(workflow, /data-testid={`create-goal-\$\{option.id\}`}/);
  assert.match(workflow, /data-testid={`create-workflow-\$\{option.id\}`}/);
  for (const id of ['music-video', 'song']) assert.match(workflow, new RegExp(`data-testid="create-workflow-${id}"`));
  const goals = read('app/veyrnox/_lib/starterModels.js').match(/export const CREATE_GOALS = \[([\s\S]*?)\];/)[1];
  for (const id of ['image', 'video']) assert.match(goals, new RegExp(`id: '${id}'`));
  assert.equal((goals.match(/id:/g) || []).length + (workflow.match(/<Link/g) || []).length, 4);
  assert.match(workflow, /t\(`public.library.\$\{option.id\}`\)/);
  for (const [key, label] of [['musicVideo', 'Create an AI Music Video'], ['song', 'Create a Song']]) {
    assert.ok(workflow.includes(`app.create.workflow.${key}.label`));
    assert.ok(catalog.includes(`"app.create.workflow.${key}.label": "${label}"`));
  }
  for (const href of ['/app/music/videos/new', '/app/music/create']) assert.match(workflow, new RegExp(`href="${href}"`), href);
  assert.doesNotMatch(workflow, /create-workflow-(?:image|video|audio)-tools|create-workflow-instruments/);
  assert.doesNotMatch(workflow, /\/app\/create\?model=mmaudio-v2/);
});

test('the signed-in Tools surface accepts one explicit media source', () => {
  const page = read('app/veyrnox/app/tools/page.js');
  const directory = read('app/veyrnox/app/tools/ToolsDirectory.js');
  assert.match(page, /new Set\(\['image', 'video', 'audio'\]\)/);
  assert.match(directory, /model\.media\?\.\[source\]\?\.required === true/);
  assert.match(directory, /data-testid={`app-tools-\$\{source\}`}/);
  for (const key of ['image', 'video', 'audio']) assert.match(directory, new RegExp(`<h1[^>]*>\\{t\\('tools\\.title\\.${key}'\\)\\}</h1>`), key);
});

test('mobile Create mirrors the workflow with compact icon surfaces', () => {
  const create = read('apps/mobile/src/app/(app)/(tabs)/create.tsx');
  const tools = read('apps/mobile/src/app/(app)/create/tools.tsx');
  const tabs = read('apps/mobile/src/components/create/CreateTypeTabs.tsx');
  assert.match(create, /<CreateTypeTabs value=\{type\}/);
  assert.match(tabs, /minHeight: MIN_TARGET/);
  assert.deepEqual([...tabs.matchAll(/type: '(\w+)', icon: '\w+'/g)].map(match => match[1]), ['image', 'video', 'musicVideo', 'song']);
  const phoneEnglish = read('apps/mobile/src/lib/i18n/messages/en/app.ts');
  assert.match(phoneEnglish, /'app\.create\.workflow\.musicVideo\.label': 'Create an AI Music Video'/);
  assert.match(phoneEnglish, /'app\.create\.workflow\.song\.label': 'Create a Song'/);
  for (const destination of ['/music/videos/new', '/music/create']) assert.ok(create.includes(`'${destination}'`), destination);
  assert.doesNotMatch(create, /pathname: '\/create\/tools'|router\.push\('\/instruments'\)/);
  assert.match(read('apps/mobile/src/lib/featureRegistry.ts'), /id: 'tools'[^\n]*menu: \{ section: 'tools', order: 0\.5/);
  assert.match(tools, /params\.source === 'audio'/);
  assert.doesNotMatch(create, /mmaudio-v2/);
});

test('web and mobile entry surfaces require payment without a free-credit promise', () => {
  const authGate = read('components/AuthGate.jsx');
  const signIn = read('apps/mobile/src/app/sign-in.tsx');
  const email = read('apps/mobile/src/app/email.tsx');
  const mobileCredits = read('apps/mobile/src/lib/i18n/messages/en/credits.ts');
  assert.match(authGate, /authGate\.creditsRequired/);
  assert.doesNotMatch(authGate, /newUsersGet10FreeCredits/);
  assert.doesNotMatch(signIn, /SignupOffer/);
  assert.doesNotMatch(email, /SignupOffer/);
  assert.doesNotMatch(mobileCredits, /free credits are waiting|unlock your free credits/i);
});

test('Music Video production activation carries its completed privacy gate', () => {
  assert.match(read('wrangler.jsonc'), /\\\"musicVideo\\\":true/);
  const privacy = read('lib/i18n/messages/legal/en/privacy.mjs');
  const structure = read('lib/i18n/legal/privacy.mjs');
  assert.match(privacy, /OpenAI’s moderation API/);
  assert.match(privacy, /up to 30 days/);
  assert.match(privacy, /does not use API data to train its models unless the customer opts in/);
  assert.match(structure, /"key":"b088"/);
  assert.match(structure, /"key":"b089"/);
});
