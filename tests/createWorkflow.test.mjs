import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Create presents the complete media workflow with separate destinations', () => {
  const page = read('app/veyrnox/app/create/page.js');
  const workflow = read('app/veyrnox/_components/CreateWorkflow.js');
  assert.match(page, /<CreateWorkflow onGoal=/);
  for (const testid of [
    'create-workflow-image', 'create-workflow-image-tools',
    'create-workflow-video', 'create-workflow-music-video', 'create-workflow-video-tools',
    'create-workflow-song', 'create-workflow-instruments', 'create-workflow-audio-tools',
  ]) assert.match(workflow, new RegExp(`testid="${testid}"`), testid);
  for (const href of [
    '/app/tools?source=image', '/app/tools?source=video', '/app/tools?source=audio',
    '/app/music/videos/new', '/app/music/create', '/app/music/instruments',
  ]) assert.match(workflow, new RegExp(`href="${href.replaceAll('?', '\\?')}"`), href);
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
  assert.match(create, /layout = 'compact'/);
  assert.match(create, /minHeight: 64/);
  for (const destination of [
    "pathname: '/create/tools', params: { source: 'image' }",
    "pathname: '/create/tools', params: { source: 'video' }",
    "pathname: '/create/tools', params: { source: 'audio' }",
    "router.push('/music/videos/new')",
    "router.push('/music/create')",
    "router.push('/instruments')",
  ]) assert.match(create, new RegExp(destination.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), destination);
  assert.match(read('apps/mobile/src/lib/featureRegistry.ts'), /id: 'tools'[^\n]*menu: \{ section: 'tools', order: 0\.5/);
  assert.match(tools, /params\.source === 'audio'/);
  assert.doesNotMatch(create, /mmaudio-v2/);
});

test('web and mobile entry surfaces require payment without a free-credit promise', () => {
  const authGate = read('components/AuthGate.jsx');
  const signIn = read('apps/mobile/src/app/sign-in.tsx');
  const email = read('apps/mobile/src/app/email.tsx');
  const mobileCredits = read('apps/mobile/src/lib/i18n/messages/en/credits.ts');
  assert.match(authGate, /authGate\.paidPlanRequired/);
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
