import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MUSIC_VIDEO_TEMPLATES, templateById } from '../app/veyrnox/_lib/music/video/templates.mjs';
import { LOOK_MAX, MUSIC_VIDEO_MODES, SHOT_MAX, buildStoryboard, textProblem } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { CAPTION_STYLES } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const tOf = (messages) => (key, values = {}) => {
  const text = messages[key];
  if (typeof text !== 'string') throw new Error(`missing ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
};

test('eight launch templates, each a recipe the current pipeline can make', () => {
  assert.equal(MUSIC_VIDEO_TEMPLATES.length, 8);
  const ids = new Set();
  for (const tpl of MUSIC_VIDEO_TEMPLATES) {
    assert.match(tpl.id, /^[a-z][a-z0-9-]{2,30}$/);
    assert.ok(!ids.has(tpl.id), tpl.id); ids.add(tpl.id);
    assert.ok(MUSIC_VIDEO_MODES.includes(tpl.mode), tpl.id);
    assert.equal(typeof tpl.cuts, 'boolean');
    assert.ok(tpl.captions === null || CAPTION_STYLES.includes(tpl.captions), tpl.id);
    assert.ok(Object.isFrozen(tpl));
  }
  assert.equal(templateById('night-drive')?.mode, 'story');
  assert.equal(templateById('nope'), null);
});

test('every template is worded in every app language, within the server limits', async () => {
  for (const { code } of LOCALES) {
    const t = tOf(await appMessagesFor(code));
    for (const tpl of MUSIC_VIDEO_TEMPLATES) {
      for (const field of ['name', 'blurb']) assert.ok(t(`app.music.video.template.${tpl.id}.${field}`).length > 0, `${code} ${tpl.id} ${field}`);
      assert.equal(textProblem(t(`app.music.video.template.${tpl.id}.look`), LOOK_MAX), null, `${code} ${tpl.id} look`);
      for (let n = 1; n <= 4; n++) assert.ok(t(`app.music.video.template.${tpl.id}.frame.${n}`).length > 0, `${code} ${tpl.id} frame ${n}`);
    }
  }
});

test('a template storyboard uses its own framings, keeps the lyric line, and stays under the shot limit', async () => {
  const t = tOf(await appMessagesFor('en'));
  const part = { startMs: 0, lengthSeconds: 30, durationMs: 60000 };
  const board = buildStoryboard(t, { lyrics: 'One line\nTwo line\nThree line\nFour line', part, templateId: 'night-drive' });
  assert.equal(board.length, 4);
  assert.ok(board[0].startsWith(t('app.music.video.template.night-drive.frame.1')));
  assert.match(board[0], /One line/);
  for (const shot of board) assert.equal(textProblem(shot, SHOT_MAX), null);
  const plain = buildStoryboard(t, { lyrics: null, part });
  assert.ok(plain[0].startsWith(t('app.music.video.frame.1')));
  const unknown = buildStoryboard(t, { lyrics: null, part, templateId: 'nope' });
  assert.deepEqual(unknown, plain);
});

test('a singing template keeps its own framings and puts the singer in the shots its mode asks for', async () => {
  const t = tOf(await appMessagesFor('en'));
  const part = { startMs: 0, lengthSeconds: 30, durationMs: 60000 };
  const board = buildStoryboard(t, { lyrics: 'One line\nTwo line\nThree line\nFour line', part, mode: 'sing', templateId: 'night-drive' });
  board.forEach((shot, i) => {
    assert.ok(shot.startsWith(t(`app.music.video.template.night-drive.frame.${i + 1}`)), `shot ${i + 1}`);
    assert.equal(textProblem(shot, SHOT_MAX), null);
  });
  assert.ok(board[0].includes(t('app.music.video.frame.sing', { line: 'One line' })));
});

test('the template row sets the form and the beat choices, and a draft remembers only a known template', () => {
  const page = ['VideoNew.jsx', 'VideoMoreControls.jsx'].map(file => readFileSync(new URL(`../app/veyrnox/_components/music/video/${file}`, import.meta.url), 'utf8')).join('\n');
  assert.match(page, /MUSIC_VIDEO_TEMPLATES\.map\(\(tpl\) =>/);
  assert.match(page, /onClick=\{\(\) => applyTemplate\(tpl\)\}/);
  assert.match(page, /cutsOn: tpl\.cuts, wordsOn: tpl\.captions !== null/);
  // A template keeps the typed prompt, the character and any edited shot: the refit reads the current board (A1).
  assert.match(page, /refit\(song, part, current, lyricGuide, tpl\.mode, tpl\.id, modelId\)/);
  const draft = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoDraft.js', import.meta.url), 'utf8');
  assert.match(draft, /templateId: templateById\(d\.templateId\)\?\.id \?\? null,/);
});

test('the row is worded in every app language', async () => {
  for (const { code } of LOCALES) {
    const m = await appMessagesFor(code);
    for (const k of ['app.music.video.templates.title', 'app.music.video.templates.help']) assert.ok(m[k]?.length > 0, `${code} ${k}`);
  }
});
