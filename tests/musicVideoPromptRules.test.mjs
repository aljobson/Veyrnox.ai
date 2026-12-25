import test from 'node:test';
import assert from 'node:assert/strict';
import * as board from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import * as rules from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

// MUSIC-VIDEO-FORM-01: the prompt and the character are typed once, written into every shot that is sent, and kept
// apart from the style. The server limits (look 200, shot 800) do not change. Limits live in one place: storyboard.mjs.
const tOf = (messages) => (key, values = {}) => {
  const text = messages[key];
  if (typeof text !== 'string') throw new Error(`missing ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
};
const cp = (text) => [...text].length;
const MODES = ['story', 'sing-story', 'sing', 'scenery'];
const SINGERS = [null, 'female', 'male'];
const STYLE_IDS = board.LOOKS;
const en = tOf(await appMessagesFor('en'));
const styleOf = (id, templateId = null) => (templateId ? en(`app.music.video.template.${templateId}.look`) : en(`app.music.video.look.${id}.text`));
const LINE = 'x'.repeat(120);

// A prompt this long always fits, whatever the language, style and character.
const ALWAYS_FITS = 280;

test('A2: one shared limit for the character (200); the prompt takes the limit of the model on the site and in the app', () => {
  assert.equal('PROMPT_MAX' in board, false);
  assert.equal(board.CHARACTER_MAX, 200);
  assert.equal(board.LOOK_MAX, 200);
  assert.equal(board.SHOT_MAX, 800);
  assert.equal('LOOK_INPUT_MAX' in board, false);
});

test('A8: text over a limit is cut only with a flag the screen can show, by code point', () => {
  assert.deepEqual(rules.limitText('abc', 3), { text: 'abc', cut: false });
  assert.deepEqual(rules.limitText('abcd', 3), { text: 'abc', cut: true });
  const emoji = '😀'.repeat(5);
  assert.deepEqual(rules.limitText(emoji, 3), { text: '😀'.repeat(3), cut: true });
  assert.equal(rules.limitText('a'.repeat(281), 280).text.length, 280);
});

test('A3: the look carries mode, style, a default performer when no character is typed, and the singing line; <= 200 in every combination', () => {
  for (const mode of MODES) for (const singer of SINGERS) for (const style of STYLE_IDS) {
    for (const templateId of [null, ...['spotlight', 'bedroom-session', 'arena-night', 'night-drive', 'paper-cut-up', 'cel-sunset', 'karaoke-glow', 'elemental']]) {
      const look = board.buildProductionLook({ mode, style: styleOf(style, templateId), singer });
      assert.ok(cp(look) <= board.LOOK_MAX, `${mode} ${singer} ${style} ${templateId}: ${cp(look)}`);
    }
  }
  const look = board.buildProductionLook({ mode: 'sing', style: styleOf('neon'), singer: 'female' });
  assert.match(look, /Character-led performance/);
  assert.match(look, /Same female singer/);
  assert.match(look, /Singing to camera/);
  assert.match(look, /Neon city/);
  assert.doesNotMatch(look, /Main character/);
  assert.doesNotMatch(board.buildProductionLook({ mode: 'sing', style: 'x', singer: 'male', character: 'the fox' }), /Same male singer/);
});

test('A3: the prompt and the character are written into every shot that is sent, and not into the look', () => {
  const shots = ['Wide view.', 'Closer view.', 'Final view.'];
  const words = { prompt: 'Rain on the window', character: 'a fox in a red coat' };
  const sent = rules.composeShots(shots, words);
  assert.equal(sent.length, 3);
  for (const text of sent) {
    assert.match(text, /Main character: a fox in a red coat\./);
    assert.match(text, /Rain on the window$/);
  }
  assert.equal(sent[0], 'Wide view. Main character: a fox in a red coat. Rain on the window');
  assert.equal(rules.composeShot('Wide view.', { prompt: '', character: '  ' }), 'Wide view.');
  assert.equal(rules.composeShot('Wide view.', { prompt: 'Neon.', character: 'Fox.' }), 'Wide view. Main character: Fox. Neon.');
  assert.doesNotMatch(board.buildProductionLook({ mode: 'story', style: styleOf('film') }), /Rain on the window|fox/);
});

test('A4: the longest default shot, with a 280-character prompt and a full character, fits 800 in all 11 languages', async () => {
  let worst = { length: 0 };
  for (const { code } of LOCALES) {
    const t = tOf(await appMessagesFor(code));
    for (const mode of MODES) {
      for (const templateId of [null, 'spotlight', 'bedroom-session', 'arena-night', 'night-drive', 'paper-cut-up', 'cel-sunset', 'karaoke-glow', 'elemental']) {
        const part = { startMs: 0, lengthSeconds: 30, durationMs: 60000 };
        // Four shots of 8 seconds and six of 5 seconds hold every framing there is.
        const shots = [8, 5].flatMap((shotSeconds) => board.buildStoryboard(t, { lyrics: Array(6).fill(LINE).join('\n'), part, mode, templateId, shotSeconds }));
        assert.equal(shots.length, 10);
        const sent = rules.composeShots(shots, { prompt: 'p'.repeat(ALWAYS_FITS), character: 'c'.repeat(board.CHARACTER_MAX) });
        for (const text of sent) {
          if (cp(text) > worst.length) worst = { length: cp(text), code, mode, templateId };
          assert.equal(board.textProblem(text, board.SHOT_MAX), null, `${code} ${mode} ${templateId}: ${cp(text)}`);
        }
      }
    }
  }
  assert.ok(worst.length <= board.SHOT_MAX, JSON.stringify(worst));
});

test('A4: an edited shot that the words push past 800 is named with how far over it is, and never cut', () => {
  const shots = ['a'.repeat(700), 'short'];
  const over = rules.overflowingShots(shots, { prompt: 'p'.repeat(240), character: '' });
  assert.deepEqual(over, [{ ordinal: 1, length: 941, over: 141, max: 800 }]);
  assert.equal(rules.composeShots(shots, { prompt: 'p'.repeat(240) })[0].length, 941);
  assert.deepEqual(rules.overflowingShots(shots, { prompt: 'p'.repeat(50) }), []);
});

test('A5: the quote body is the exact text sent: the look and every composed shot pass the server rules', async () => {
  const t = tOf(await appMessagesFor('de'));
  const part = { startMs: 0, lengthSeconds: 15, durationMs: 60000 };
  const shots = board.buildStoryboard(t, { lyrics: LINE, part, mode: 'sing-story' });
  const words = { prompt: 'Nachtzug, Regen', character: 'eine Frau mit rotem Mantel' };
  const body = {
    version_id: '6f1f3d2a-0c1b-4b8e-9a4e-2f7d1c3b5a10', start_ms: 0, length_seconds: 15, aspect: '9:16', look: board.buildProductionLook({ mode: 'sing-story', style: styleOf('neon'), singer: 'female', character: words.character }),
    shots: rules.composeShots(shots, words),
  };
  assert.equal(parseMusicVideoQuote({ ...body, resolution: '720p' }).ok, true);
  assert.ok(body.shots.every((shot) => shot.endsWith('Nachtzug, Regen') && shot.includes('Main character: eine Frau mit rotem Mantel.')));
});

test('A9: a build-88 draft whose prompt is its style text becomes that style with an empty prompt; other text stays as the prompt', () => {
  const textOf = (key) => key === 'app.music.video.look.neon.text' ? 'Neon city at night' : key === 'app.music.video.template.spotlight.look' ? 'One hard white spotlight' : undefined;
  assert.deepEqual(rules.migrateLegacyForm({ lookId: 'neon', look: 'Neon city at night', templateId: null }, textOf), { lookId: 'neon', look: '', templateId: null });
  assert.deepEqual(rules.migrateLegacyForm({ lookId: null, look: 'One hard white spotlight', templateId: 'spotlight' }, textOf), { lookId: null, look: '', templateId: 'spotlight' });
  assert.deepEqual(rules.migrateLegacyForm({ lookId: 'neon', look: 'My own words', templateId: null }, textOf), { lookId: 'neon', look: 'My own words', templateId: null });
  assert.deepEqual(rules.migrateLegacyForm({ lookId: null, look: '', templateId: null }, textOf), { lookId: null, look: '', templateId: null });
});

test('A9: a style or a prompt alone is enough to continue; neither alone is blocked', () => {
  assert.equal(rules.hasVisual({ lookId: 'neon', templateId: null, look: '' }), true);
  assert.equal(rules.hasVisual({ lookId: null, templateId: null, look: 'Only my words' }), true);
  assert.equal(rules.hasVisual({ lookId: null, templateId: null, look: '   ' }), false);
  assert.equal(rules.hasVisual({ lookId: 'not-a-style', templateId: null, look: '' }), false);
});

test('A1: choosing a style, idea or template keeps the prompt, the character and edited shots (pure rule)', () => {
  const before = { lookId: null, templateId: null, look: 'My prompt', character: 'Fox', mvMode: 'story' };
  const after = rules.afterStyleChoice(before, 'neon');
  assert.equal(after.lookId, 'neon');
  assert.equal(after.look, 'My prompt');
  assert.equal(after.character, 'Fox');
  const tpl = rules.afterTemplateChoice(before, { id: 'spotlight', mode: 'sing' });
  assert.equal(tpl.templateId, 'spotlight');
  assert.equal(tpl.mvMode, 'sing');
  assert.equal(tpl.look, 'My prompt');
  assert.equal(tpl.character, 'Fox');
});
