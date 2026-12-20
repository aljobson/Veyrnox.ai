import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { FIRST_ROLES, FIRST_DESTINATIONS } from '../app/veyrnox/_lib/firstProfile.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

test('the flow is a modal dialog mounted on the app home, inside the age gate\'s children, and skippable on every screen', async () => {
  const flow = await read('app/veyrnox/_components/FirstRunFlow.js');
  assert.match(flow, /role="dialog"/);
  assert.match(flow, /aria-modal="true"/);
  assert.match(flow, /data-testid="first-run-skip"/);
  assert.match(flow, /Escape/);
  assert.ok(!/skipRest/.test(flow), 'Escape dismisses without fabricating skipped answers');
  assert.match(flow, /const STEPS = \['goal', 'destination', 'role'\]/);
  assert.match(flow, /first-run-sample/);
  assert.match(flow, /first-run-idea/);
  assert.match(flow, /first-run-chips/);
  assert.match(flow, /captureProductEvent\('onboarding_step'/);
  const question = await read('app/veyrnox/_components/FirstRunQuestion.js');
  assert.match(question, /data-testid="first-run-motion-preview"/);
  assert.match(question, /autoPlay=\{motionAllowed && !previewsPaused\}/);
  assert.match(question, /<PreviewToggle className="[^"]*end-4[^"]*z-10[^"]*min-h-11[^"]*focus-visible/);
  assert.match(question, /const previewsPaused = usePreviewsPaused\(\)/);
  assert.match(question, /if \(!motionAllowed \|\| previewsPaused\) \{\s*video\.pause\(\)/);
  assert.match(question, /muted loop playsInline preload="metadata"/);
  assert.match(question, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(question, /vx-onboarding-wireframe/);
  assert.match(question, /const PREVIEW_ORDER = \['video', 'image', 'audio', 'edit-video', 'edit-music'\]/);
  assert.match(question, /if \(!open \|\| !motionAllowed \|\| previewHeld \|\| previewsPaused\) return undefined;/);
  const css = await read('app/veyrnox/veyrnox.css');
  assert.match(css, /html\[data-vx-previews-paused\] \.vx-onboarding-wireframe,\s*html\[data-vx-previews-paused\] \.vx-onboarding-orbit\s*\{ animation-play-state: paused; \}/);
  assert.match(question, /useEffect\(\(\) => \{\s*setPreviewPointerInside\(false\);\s*setPreviewFocusInside\(false\);\s*setHoveredGoal\(null\);\s*setPreviewGoal\('video'\);\s*\}, \[open, owner\]\)/);
  assert.match(question, /}, 5000\)/);
  assert.doesNotMatch(question, /data-previewing=\{[^}]*previewGoal/);
  assert.match(question, /data-previewing=\{hoveredGoal === choice\.id/);
  for (const clip of ['viral-flash-comic', 'viral-modern-montage', 'creator-community-nightlife-dj-set', 'creator-edit-the-sky', 'creator-community-music-video-duo']) {
    assert.match(question, new RegExp(`/showcase/${clip}\\.mp4`));
    assert.match(question, new RegExp(`/showcase/${clip}\\.jpg`));
  }
  const home = await read('app/veyrnox/app/page.js');
  assert.match(home, /<FirstRunFlow \/>/);
  const template = await read('app/veyrnox/app/template.js');
  assert.ok(template.indexOf('<AgeConfirmationGate') < template.indexOf('{children}'), 'the page, and so the flow, renders inside the age gate');
  assert.ok(!/FirstRunFlow/.test(template), 'the flow is not mounted outside the gate');
});

test('Create reads the answers through one hook and the page stays small', async () => {
  const create = await read('app/veyrnox/app/create/useCreateState.js');
  assert.match(create, /useFirstRunCreate\(/);
  assert.ok(!/firstProfile|firstRun/i.test(create.replace(/useFirstRunCreate/g, '')), 'no first-run logic grows the Create page');
});

test('the web account read has a bounded fallback and retries again when connectivity returns', async () => {
  const hook = await readFile(new URL('../app/veyrnox/_lib/useFirstProfile.js', import.meta.url), 'utf8');
  assert.match(hook, /REMOTE_DEADLINE_MS = 5000/);
  assert.match(hook, /failures\.current <= 3/);
  assert.match(hook, /addEventListener\('online'/);
  assert.match(hook, /addEventListener\('visibilitychange'/);
  assert.match(hook, /offline\.kind === 'signed-out'[\s\S]{0,160}readDeviceAnswers\(\)/,
    'signed-out browsing keeps this device\'s non-account personalization');
  assert.match(hook, /completed: offline\.completed, uiComplete: onboardingUiComplete\(offline\)/,
    'pending completion requests stay visually complete without changing authoritative completion');
  const flow = await readFile(new URL('../app/veyrnox/_components/FirstRunFlow.js', import.meta.url), 'utf8');
  assert.match(flow, /!profile\.uiComplete/);
});

test('every first-run word has copy in all 11 locales', async () => {
  const keys = [
    'personalise', 'label', 'roleTitle', 'destTitle', 'suggested', 'firstFrame', 'motionStudy',
    ...FIRST_ROLES.map((id) => `role.${id}`), ...FIRST_DESTINATIONS.map((id) => `dest.${id}`),
    'example.work.image', 'example.work.video', 'example.work.audio',
  ].map((k) => `app.create.firstRun.${k}`);
  for (const code of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${code}/create.mjs`);
    for (const key of keys) assert.ok(typeof messages[key] === 'string' && messages[key].length > 0, `${code} is missing ${key}`);
  }
});

test('one-question title and reused labels match byte-for-byte on all eleven locales', async () => {
  for (const code of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${code}/create.mjs`);
    const mobile = readCatalog(new URL(`../apps/mobile/src/lib/i18n/messages/${code === 'en' ? 'en/create' : `app/${code}`}.ts`, import.meta.url).pathname);
    for (const suffix of ['firstRun.makeTitle', 'firstRun.personalise', ...['image', 'video', 'audio', 'skip'].map(k => `firstGoal.${k}`)]) {
      const value = messages[`app.create.${suffix}`];
      assert.ok(value, `${code}: ${suffix}`);
      assert.equal(mobile[`create.${suffix}`], value, `${code}: ${suffix}`);
    }
  }
});

import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as firstProfile from '../app/veyrnox/_lib/firstProfile.js';
import * as firstGoal from '../app/veyrnox/_lib/firstGoal.js';
import { readCatalog } from '../apps/mobile/scripts/sync-web-i18n.mjs';
function oneQuestionHarness({ reducedMotion = false } = {}) {
  const h = hookHarness({ browser: { matchMedia: () => ({ matches: reducedMotion }) } });
  const profile = { userId: 'A', signedIn: true, ready: true, unresolved: false, uiComplete: false, goal: null, role: 'business', destination: 'reels', completed: false };
  const writes = [], pushes = [], handoffs = [], events = [];
  let owner = 'A', handover = null, resolution = null, paused = false;
  const PreviewToggle = () => null;
  const sync = {
    isFirstRunDismissed: () => false, dismissFirstRun: () => {},
    saveDeviceAnswers: v => writes.push(['device', v]), saveDeviceOnboarding: (id, v) => writes.push([id, v]),
    scheduleOnboardingReplay: async () => {}, setFirstRunHandoff: v => handoffs.push(v),
  };
  const { FirstRunQuestion } = h.load('app/veyrnox/_components/FirstRunQuestion.js', {
    'next/navigation': { useRouter: () => ({ push: v => pushes.push(v) }) },
    '../../../components/I18nProvider': { useI18n: () => ({ t: k => k }) },
    './PreviewToggle': { PreviewToggle },
    '../_lib/previewMotion': { usePreviewsPaused: () => paused },
    '../_lib/firstProfile': firstProfile, '../_lib/firstProfileSync': sync,
    '../_lib/useFirstProfile': { useFirstProfile: () => profile },
    '../../lib/authClient': { getStoredUserId: () => owner },
    '../../lib/analyticsClient': { captureProductEvent: (...v) => events.push(v) },
    '../../../lib/firstRunHandover': { deviceStorage: () => ({}), readFirstRunHandover: () => handover, firstRunHandoverResolutionAfter: () => resolution },
  });
  return { h, profile, writes, pushes, handoffs, events, PreviewToggle, pause: v => { paused = v; }, render: () => h.render(FirstRunQuestion),
    owner: v => { owner = v; }, handover: v => { handover = v; }, resolution: v => { resolution = v; } };
}

test('one dialog exposes image/video/audio/edit video/edit music/Skip in order and each answer completes with its own destination', () => {
  const choices = [
    { id: 'image', goal: 'image', label: 'image', to: '/app/create' },
    { id: 'video', goal: 'video', label: 'video', to: '/app/create' },
    { id: 'audio', goal: 'audio', label: 'audio', to: '/app/music/create' },
    { id: 'edit-video', goal: 'edit', label: 'editVideo', to: '/app/editor' },
    { id: 'edit-music', goal: 'edit', label: 'editMusic', to: '/app/music/beats' },
  ];
  for (const choice of [...choices, { id: 'skipped', goal: 'skipped' }]) {
    const { goal } = choice;
    const h = oneQuestionHarness();
    const tree = h.render(), buttons = nodes(tree).filter(n => n.type === 'button');
    assert.equal(tree.props.role, 'dialog'); assert.equal(tree.props['aria-modal'], 'true');
    assert.deepEqual(buttons.map(b => b.props.children), [...choices.map(c => c.label), 'skip'].map(k => `app.create.firstGoal.${k}`));
    assert.ok(buttons.every(b => /min-h-(11|12)/.test(b.props.className) && /focus-visible/.test(b.props.className)));
    buttons[goal === 'skipped' ? choices.length : choices.indexOf(choice)].props.onClick();
    assert.deepEqual(h.writes, [['device', { goal }], ['A', { goal, role: 'business', destination: 'reels', version: 0, currentStep: null, completed: true, pending: true }]]);
    assert.deepEqual(h.pushes, goal === 'skipped' ? [] : [choice.to]);
    assert.deepEqual(h.handoffs, ['image', 'video'].includes(goal) ? [goal] : []);
    assert.equal(h.render(), null);
    assert.ok(h.events.every(([, props]) => !('goal' in props)));
    h.h.dispose();
  }
});

test('the preview shows Make, Edit and Publish as one journey, starting at the step the hovered choice begins at', () => {
  const h = oneQuestionHarness();
  const journey = (tree) => nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-journey');
  const current = (tree) => nodes(journey(tree)).filter(n => n.type === 'li').map(li => li.props['aria-current'] === 'step');
  let tree = h.render();
  assert.equal(journey(tree).type, 'ol');
  assert.equal(journey(tree).props['aria-label'], 'app.create.firstRun.journey.title');
  assert.deepEqual(nodes(journey(tree)).filter(n => n.type === 'li').map(li => li.key), ['make', 'edit', 'share']);
  assert.deepEqual(current(tree), [true, false, false]);
  const editMusic = nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-edit-music');
  editMusic.props.onFocus();
  tree = h.render();
  assert.deepEqual(current(tree), [false, true, false]);
  h.h.dispose();
});

test('the preview cycles through all five choices and stays held until both pointer and focus leave', async () => {
  const h = oneQuestionHarness();
  const group = tree => nodes(tree).find(n => n.props?.role === 'group');
  const previewing = tree => nodes(tree).find(n => n.type === 'video').props.src;
  const highlighted = tree => nodes(tree).filter(n => n.props?.['data-previewing'] === 'true').map(n => n.props['data-testid']);
  try {
    let tree = h.render();
    assert.equal(h.h.timers.size, 1);
    assert.deepEqual(highlighted(tree), [], 'no answer looks selected before interaction');
    for (const clip of ['viral-flash-comic', 'creator-community-nightlife-dj-set', 'creator-edit-the-sky', 'creator-community-music-video-duo', 'viral-modern-montage']) {
      await h.h.tick(); tree = h.render();
      assert.equal(previewing(tree), `/showcase/${clip}.mp4`);
      assert.deepEqual(highlighted(tree), [], 'automatic stage cycling never highlights an answer');
    }
    group(tree).props.onPointerEnter();
    nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-image').props.onPointerEnter();
    tree = h.render();
    assert.deepEqual(highlighted(tree), ['first-run-goal-image']);
    assert.equal(previewing(tree), '/showcase/viral-flash-comic.mp4');
    group(tree).props.onFocus();
    nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-edit-video').props.onFocus();
    tree = h.render();
    assert.equal(h.h.timers.size, 0);
    assert.equal(previewing(tree), '/showcase/creator-edit-the-sky.mp4');
    assert.deepEqual(highlighted(tree), ['first-run-goal-edit-video']);
    group(tree).props.onPointerLeave();
    tree = h.render();
    assert.equal(h.h.timers.size, 0, 'keyboard focus still holds the preview');
    assert.deepEqual(highlighted(tree), [], 'pointer leaving the group clears the user highlight');
    nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-edit-video').props.onFocus();
    tree = h.render();
    group(tree).props.onBlur({ currentTarget: { contains: () => true }, relatedTarget: {} });
    tree = h.render();
    assert.equal(h.h.timers.size, 0, 'moving focus within the group stays held');
    assert.deepEqual(highlighted(tree), ['first-run-goal-edit-video']);
    group(tree).props.onBlur({ currentTarget: { contains: () => false }, relatedTarget: null });
    tree = h.render();
    assert.equal(h.h.timers.size, 1);
    assert.deepEqual(highlighted(tree), [], 'focus leaving the group clears the user highlight');
    await h.h.tick(); tree = h.render();
    assert.equal(previewing(tree), '/showcase/creator-community-music-video-duo.mp4');
    assert.deepEqual(highlighted(tree), [], 'resuming the cycle does not restore the highlight');
    group(tree).props.onPointerEnter();
    group(tree).props.onFocus();
    tree = h.render();
    group(tree).props.onBlur({ currentTarget: { contains: () => false }, relatedTarget: null });
    tree = h.render();
    assert.equal(h.h.timers.size, 0, 'pointer still holds the preview after focus leaves');
    group(tree).props.onPointerLeave();
    tree = h.render();
    assert.equal(h.h.timers.size, 1);
    tree.props.onKeyDown({ key: 'Escape' });
    assert.equal(h.render(), null);
    assert.equal(h.h.timers.size, 0, 'closing the dialog clears the cycle');
  } finally { h.h.dispose(); }
});

test('the Create a Song preview shows its locked clip and no credit cost', () => {
  const h = oneQuestionHarness();
  try {
    nodes(h.render()).find(n => n.props?.['data-testid'] === 'first-run-goal-audio').props.onPointerEnter();
    const stage = nodes(h.render()).find(n => n.props?.['data-testid'] === 'first-run-motion-preview');
    assert.equal(nodes(stage).find(n => n.type === 'video').props.src, '/showcase/creator-community-nightlife-dj-set.mp4');
    assert.doesNotMatch(JSON.stringify(stage, (key, value) => (key === 'ref' ? undefined : value)), /credit|cost|price/i);
  } finally { h.h.dispose(); }
});

test('the persistent preview switch stops cycling and autoplay, resumes, and never overrides reduced motion', async () => {
  for (const reducedMotion of [false, true]) {
    const h = oneQuestionHarness({ reducedMotion });
    const video = tree => nodes(tree).find(n => n.type === 'video');
    try {
      h.render();
      let tree = h.render();
      const stage = nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-motion-preview');
      assert.equal(nodes(stage).filter(n => n.type === h.PreviewToggle).length, 1);
      assert.equal(video(tree).props.autoPlay, !reducedMotion);
      h.pause(true);
      tree = h.render();
      const src = video(tree).props.src;
      assert.equal(video(tree).props.autoPlay, false);
      assert.equal(h.h.timers.size, 0);
      for (let cycle = 0; cycle < 7; cycle++) await h.h.tick();
      assert.equal(video(h.render()).props.src, src);
      h.pause(false);
      tree = h.render();
      assert.equal(video(tree).props.autoPlay, !reducedMotion);
      assert.equal(h.h.timers.size, reducedMotion ? 0 : 1);
      await h.h.tick();
      assert.equal(video(h.render()).props.src === src, reducedMotion);
    } finally { h.h.dispose(); }
  }
});

test('closing or changing accounts clears pointer, focus and hover holds and restarts at video', async () => {
  for (const close of ['Escape', 'click', 'owner-change', 'closed']) {
    const h = oneQuestionHarness();
    try {
      let tree = h.render();
      const group = nodes(tree).find(n => n.props?.role === 'group');
      group.props.onPointerEnter();
      group.props.onFocus();
      nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-edit-music').props.onFocus();
      tree = h.render();
      assert.equal(h.h.timers.size, 0);
      if (close === 'Escape') tree.props.onKeyDown({ key: 'Escape' });
      if (close === 'click') nodes(tree).find(n => n.props?.['data-testid'] === 'first-run-goal-image').props.onClick();
      if (close === 'closed') h.profile.ready = false;
      if (close !== 'owner-change') assert.equal(h.render(), null);
      if (close !== 'closed') { h.owner('B'); h.profile.userId = 'B'; }
      h.profile.ready = true;
      h.render(); // Flush the reset effect before inspecting its next render.
      tree = h.render();
      assert.equal(nodes(tree).find(n => n.type === 'video').props.src, '/showcase/viral-modern-montage.mp4');
      assert.equal(nodes(tree).filter(n => n.props?.['data-previewing'] === 'true').length, 0);
      assert.equal(h.h.timers.size, 1);
      await h.h.tick();
      assert.equal(nodes(h.render()).find(n => n.type === 'video').props.src, '/showcase/viral-flash-comic.mp4');
    } finally { h.h.dispose(); }
  }
});

test('Escape stores no answers; stale owners cannot answer; pending or resolved handovers suppress for the page session', () => {
  const escape = oneQuestionHarness();
  escape.render().props.onKeyDown({ key: 'Escape' });
  assert.deepEqual(escape.writes, []); assert.equal(escape.render(), null);
  const stale = oneQuestionHarness(); const button = nodes(stale.render()).find(n => n.type === 'button');
  stale.owner('B'); button.props.onClick(); assert.deepEqual(stale.pushes, []); assert.deepEqual(stale.writes, []);
  for (const kind of ['handover', 'resolution']) {
    const h = oneQuestionHarness(); h[kind]({ at: Date.now() });
    assert.equal(h.render(), null); h[kind](null); assert.equal(h.render(), null);
  }
});

test('flag dispatch keeps old flow off and hides Create card before any effects run', async () => {
  const h = hookHarness(); let enabled = false;
  const New = () => null;
  const { FirstRunFlow } = h.load('app/veyrnox/_components/FirstRunFlow.js', {
    './FirstRunFlag': { useFirstRunEnabled: () => enabled }, './FirstRunQuestion': { FirstRunQuestion: New },
  });
  assert.notEqual(h.render(FirstRunFlow).type, New); enabled = true; assert.equal(h.render(FirstRunFlow).type, New);
  const card = h.load('app/veyrnox/_components/FirstGoalCard.js', { './FirstRunFlag': { useFirstRunEnabled: () => true }, '../_lib/firstGoal': firstGoal });
  assert.equal(h.render(card.FirstGoalCard, {}), null);
  const layout = await read('app/veyrnox/app/layout.js');
  assert.match(layout, /FirstRunFlagProvider enabled=\{appRuntimeFlag\('firstRun'\)\}/);
});

test('the profile hook keeps completed version-zero answers and work personalisation while replay is delayed or fails', async () => {
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  try {
    for (const remoteAvailable of [true, false]) {
      const h = hookHarness(); let owner = 'A', release;
      const pending = firstProfile.goalOnlyOnboarding('video', { role: 'business', destination: 'reels' });
      const { useFirstProfile } = h.load('app/veyrnox/_lib/useFirstProfile.js', {
        '../../lib/authClient': { getStoredUserId: () => owner, onSessionChange: () => () => {} },
        './firstProfile': firstProfile,
        '../_components/FirstRunFlag': { useFirstRunEnabled: () => true },
        './firstProfileSync': {
          fetchRemoteAnswers: async () => remoteAvailable ? { kind: 'answers', goal: null, role: null, destination: null, version: 1, completed: false, currentStep: 'goal' } : { kind: 'unavailable' },
          readOfflineOnboarding: id => id === 'A' ? { kind: 'answers', ...pending } : { kind: 'unresolved' },
          scheduleOnboardingReplay: () => new Promise(resolve => { release = resolve; }),
        },
      });
      h.render(useFirstProfile); await new Promise(resolve => setImmediate(resolve));
      let state = h.render(useFirstProfile);
      assert.equal(state.uiComplete, true); assert.equal(state.role, 'business'); assert.equal(state.destination, 'reels');
      release(pending); await new Promise(resolve => setImmediate(resolve));
      state = h.render(useFirstProfile);
      assert.equal(state.uiComplete, true); assert.equal(firstProfile.defaultAspectFor(state.destination), '9:16');
      owner = 'B'; state = h.render(useFirstProfile);
      assert.equal(state.ready, false, 'new account cannot inherit the prior account’s loaded answers for one render');
      assert.equal(state.role, null);
      h.dispose();
    }
  } finally { delete globalThis.document; }
});
