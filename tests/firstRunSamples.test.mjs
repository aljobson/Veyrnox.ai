import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { MAX_FILM_BYTES } from '../app/veyrnox/_lib/film.js';
import * as firstGoal from '../app/veyrnox/_lib/firstGoal.js';
import * as firstProfile from '../app/veyrnox/_lib/firstProfile.js';
import * as samples from '../app/veyrnox/_lib/firstRunSamples.js';
import * as translate from '../lib/i18n/translate.mjs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';

const { FIRST_RUN_SAMPLES, FIRST_RUN_SAMPLE_ORDER } = samples;
const MAX_POSTER_BYTES = 150 * 1024;
const byTestId = (tree, id) => nodes(tree).find((node) => node.props?.['data-testid'] === id);

test('every first-run film is in public/ with its poster, and stays small', async () => {
  const films = Object.values(FIRST_RUN_SAMPLES);
  assert.equal(new Set(films.map(({ src }) => src)).size, 6);
  for (const { src, poster } of films) {
    const [film, still] = await Promise.all([src, poster].map((path) => stat(new URL(`../public${path}`, import.meta.url))));
    assert.ok(film.size > 0 && film.size <= MAX_FILM_BYTES, `${src} is ${film.size} bytes`);
    assert.ok(still.size > 0 && still.size <= MAX_POSTER_BYTES, `${poster} is ${still.size} bytes`);
  }
});

test('the phone app plays the same films as the website', async () => {
  const phone = await readFile(new URL('../apps/mobile/src/lib/firstRunShowcaseClips.ts', import.meta.url), 'utf8');
  for (const { src, poster } of Object.values(FIRST_RUN_SAMPLES)) {
    assert.ok(phone.includes(`video: '${src}'`), `the phone does not play ${src}`);
    assert.ok(phone.includes(`poster: '${poster}'`), `the phone does not show ${poster}`);
  }
});

test('every answer to the first question has a film, except the one that is not sure yet', () => {
  const shown = Object.fromEntries(firstGoal.FIRST_GOALS.map(({ id }) => [id, samples.sampleForGoal(id)]));
  assert.deepEqual(shown, { image: 'image', video: 'video', audio: 'audio', edit: 'edit-video', publish: 'publish', unsure: null });
  for (const nothing of ['skipped', null, undefined, 'constructor']) assert.equal(samples.sampleForGoal(nothing), null);
});

function liveFlow() {
  const h = hookHarness();
  const profile = { userId: 'A', signedIn: true, ready: true, unresolved: false, uiComplete: false, goal: null, role: null, destination: null, currentStep: null, completed: false };
  const FirstRunSample = () => null, PreviewToggle = () => null;
  const { FirstRunFlow } = h.load('app/veyrnox/_components/FirstRunFlow.js', {
    'next/navigation': { useRouter: () => ({ push() {} }) },
    'next/image': { default: () => null },
    '../../../components/I18nProvider': { useI18n: () => ({ t: (key) => key }) },
    '../../../lib/i18n/translate.mjs': translate,
    './FirstRunFlag': { useFirstRunEnabled: () => false },
    './FirstRunQuestion': { FirstRunQuestion: () => null },
    './FirstRunSample': { FirstRunSample }, './PreviewToggle': { PreviewToggle },
    '../_lib/firstGoal': firstGoal, '../_lib/firstProfile': firstProfile, '../_lib/firstRunSamples': samples,
    '../_lib/firstProfileSync': { isFirstRunDismissed: () => false, dismissFirstRun() {}, saveDeviceAnswers() {}, saveDeviceOnboarding() {}, scheduleOnboardingReplay: async () => {}, setFirstRunHandoff() {} },
    '../_lib/useFirstProfile': { useFirstProfile: () => profile },
    '../../lib/authClient': { getStoredUserId: () => 'A' },
    '../../lib/analyticsClient': { captureProductEvent() {} },
    '../../../lib/veyMood': { signalVeyMood() {} },
  });
  // The dispatcher picks the flow; the live questions are the component it returns.
  const Questions = h.render(FirstRunFlow).type;
  const render = () => h.render(Questions);
  return { h, render, FirstRunSample, PreviewToggle, film: () => nodes(render()).find((node) => node.type === FirstRunSample).props.sample };
}

test('the live questions show the film for the answer being looked at, and every film in turn otherwise', () => {
  const flow = liveFlow();
  try {
    assert.equal(flow.film(), null);
    const group = () => nodes(flow.render()).find((node) => node.props?.role === 'group').props;
    const leave = { onPointerEnter: () => group().onPointerLeave(), onFocus: () => group().onBlur({ currentTarget: { contains: () => false }, relatedTarget: null }) };
    for (const enter of ['onPointerEnter', 'onFocus']) {
      for (const [goal, film] of [['publish', 'publish'], ['video', 'video'], ['edit', 'edit-video'], ['unsure', null]]) {
        byTestId(flow.render(), `first-run-goal-${goal}`).props[enter]();
        assert.equal(flow.film(), film, `${goal} ${enter}`);
      }
      byTestId(flow.render(), 'first-run-goal-publish').props[enter]();
      group().onBlur({ currentTarget: { contains: () => true }, relatedTarget: {} });
      assert.equal(flow.film(), 'publish', 'moving between two answers never goes back to the first film');
      leave[enter]();
      assert.equal(flow.film(), null);
    }
    assert.equal(nodes(flow.render()).filter((node) => node.type === flow.PreviewToggle).length, 1, 'moving pictures need a pause control');
  } finally { flow.h.dispose(); }
});

test('"where will it go" always shows publishing, and the last question goes back to the chosen answer', () => {
  const flow = liveFlow();
  try {
    byTestId(flow.render(), 'first-run-goal-image').props.onClick();
    assert.equal(flow.film(), 'publish');
    byTestId(flow.render(), 'first-run-destination-youtube').props.onClick();
    assert.ok(byTestId(flow.render(), 'first-run-role-business'));
    assert.equal(flow.film(), 'image');
  } finally { flow.h.dispose(); }
});

function samplePlayer({ reducedMotion = false } = {}) {
  const listeners = new Set(), preference = { matches: reducedMotion, addEventListener: (_type, listener) => listeners.add(listener), removeEventListener: (_type, listener) => listeners.delete(listener) };
  const h = hookHarness({ browser: { matchMedia: () => preference } });
  let paused = false;
  const { FirstRunSample } = h.load('app/veyrnox/_components/FirstRunSample.js', {
    '../_lib/previewMotion': { usePreviewsPaused: () => paused }, '../_lib/firstRunSamples': samples,
  });
  const calls = [], element = { play: async () => { calls.push('play'); }, pause: () => { calls.push('pause'); } };
  const video = (props = {}) => {
    const node = nodes(h.render(FirstRunSample, props)).find(({ type }) => type === 'video');
    (node.ref ?? node.props.ref).current = element;
    return node.props;
  };
  return { h, video, calls, listeners, pause: (value) => { paused = value; }, prefer: (value) => { preference.matches = value; listeners.forEach((listener) => listener()); } };
}

test('with no answer picked the films play one after another, each to its end', () => {
  const player = samplePlayer();
  try {
    const seen = [...FIRST_RUN_SAMPLE_ORDER, FIRST_RUN_SAMPLE_ORDER[0]].map(() => {
      const { src, poster, loop, muted, onEnded } = player.video();
      assert.equal(loop, false); assert.equal(muted, true);
      onEnded();
      return [src, poster];
    });
    assert.deepEqual(seen, [...FIRST_RUN_SAMPLE_ORDER, FIRST_RUN_SAMPLE_ORDER[0]].map((id) => [FIRST_RUN_SAMPLES[id].src, FIRST_RUN_SAMPLES[id].poster]));
    const publish = player.video({ sample: 'publish' });
    assert.equal(publish.src, '/film/publish-a-video.mp4');
    assert.equal(publish.loop, true);
  } finally { player.h.dispose(); }
});

test('the film keeps still for the pause button and for reduced motion, and follows a change of either', () => {
  const player = samplePlayer({ reducedMotion: true });
  const last = () => { player.video(); player.video(); return player.calls.at(-1); };
  try {
    last();
    assert.ok(!player.calls.includes('play'), 'it never starts by itself under reduced motion');
    player.prefer(false); assert.equal(last(), 'play');
    player.pause(true); assert.equal(last(), 'pause');
    player.pause(false); assert.equal(last(), 'play');
    player.prefer(true); assert.equal(last(), 'pause');
  } finally { player.h.dispose(); }
  assert.equal(player.listeners.size, 0, 'the listener is removed with the film');
});
