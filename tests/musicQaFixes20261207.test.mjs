import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import * as sunoForm from '../app/veyrnox/_components/music/musicSunoForm.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const studio = read('app/veyrnox/_components/music/MusicServerStudio.jsx');
const simple = studio.slice(studio.indexOf('function SunoSimpleFields'), studio.indexOf('function SunoCustomDraftFields'));
const custom = studio.slice(studio.indexOf('function SunoCustomDraftFields'), studio.indexOf('function CustomDraftFields'));

test('Suno Describe starts with vocals unless the model requires instrumental', () => {
  assert.equal(sunoForm.initialSunoInstrumental({}), false);
  assert.equal(sunoForm.initialSunoInstrumental({ instrumental_only: true }), true);
  assert.equal(sunoForm.initialSunoInstrumental(undefined), false);
  assert.match(studio, /\[sunoInstrumental, setSunoInstrumental\] = useState\(\(\) => initialSunoInstrumental\(model\)\)/);
  // Entitlements load after the first render and the model can change: the voice default follows the chosen model.
  assert.match(studio, /if \(voiceModelId\.current !== model\?\.id\) \{ voiceModelId\.current = model\?\.id; setSunoInstrumental\(instrumentalOnly\); \}/);
  // A refresh of the same model keeps the person's choice unless the model can no longer sing.
  assert.match(studio, /else if \(instrumentalOnly\) setSunoInstrumental\(true\);\n  \}, \[model\?\.id, instrumentalOnly\]\);/);
  assert.match(studio, /<SunoSimpleFields[^\n]*instrumental=\{sunoInstrumental\} setInstrumental=\{setSunoInstrumental\}/);
  assert.match(studio, /\[instrumental, setInstrumental\] = useState\(true\)/, 'non-Suno default stays unchanged');
});

test('Describe restore notice clears only its own text, direction, vocal choice and quote', () => {
  assert.match(studio, /if \(!sampleSeed && !licensedTemplate && !challengeSeed && restored\) \{\s*setDescription\(restored\);\s*setDescribeRestored\(true\);/);
  assert.match(simple, /describeRestored \? <MusicDescribeRestoredNotice onStartFresh=\{startFresh\}/);
  const notice = read('app/veyrnox/_components/music/MusicDescribeRestoredNotice.jsx');
  assert.match(notice, /role="status"/);
  assert.match(notice, /app\.music\.suno\.draftRestored/);
  assert.match(notice, /app\.music\.suno\.startFresh/);
  const reset = simple.match(/function startFresh\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  for (const statement of ["setDescription('');", 'setDirection(EMPTY_MUSIC_DIRECTION);', 'setInstrumental(initialSunoInstrumental(model));', 'setDescribeRestored(false);', 'clearQuote();']) assert.ok(reset.includes(statement), statement);
  assert.doesNotMatch(simple, /custom\.clearDraft/);
});

test('Lyrics Start fresh has no undefined direction setter and waits for conflict resolution', () => {
  const reset = custom.match(/function startFresh\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(reset, /custom\.clearDraft\(\)/);
  assert.match(reset, /setControls\(SUNO_CONTROL_DEFAULTS\)/);
  assert.match(reset, /clearQuote\(\)/);
  assert.doesNotMatch(reset, /\bsetDirection\(/);
  assert.match(custom, /onClick=\{startFresh\} disabled=\{Boolean\(custom\.conflict\)\}/);
});

test('Music uses the app navigation account balance without an empty Credits chip', () => {
  const shell = read('app/veyrnox/_components/music/MusicPreviewShell.jsx');
  assert.match(shell, /<AppNav active="music" readAccount=\{serverMode\}/);
  assert.doesNotMatch(shell, /href="\/app\/credits"|>\s*Credits\s*</);
});

test('all locale subtitles describe the music workspace plainly', async () => {
  const locales = readdirSync(new URL('../lib/i18n/messages/app/', import.meta.url), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  let checked = 0;
  for (const locale of locales) {
    const url = new URL(`../lib/i18n/messages/app/${locale}/music-beat-polish.mjs`, import.meta.url);
    const { default: messages } = await import(url);
    for (const key of ['subtitleLibrary', 'subtitleServer']) {
      const value = messages[`app.music.beat.shell.${key}`];
      assert.ok(value, `${locale}: ${key}`);
      assert.doesNotMatch(value, /private beta|authenticated|beta|bêta|प्राइवेट बीटा|プライベートベータ|비공개 베타|Закрытая бета|内测版|نسخة تجريبية خاصة/i);
    }
    checked++;
  }
  assert.equal(checked, 11);
});

test('singular video paths redirect only valid list, new and UUID paths', async () => {
  const source = read('app/veyrnox/app/music/[[...path]]/page.js');
  assert.match(source, /path\[0\] === 'video'/);
  const { isUuid } = await import('../lib/validate.js');
  const loaded = { exports: {} };
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const navigation = { redirect: path => { throw new Error(`redirect:${path}`); }, notFound: () => { throw new Error('404'); } };
  new Function('require', 'module', 'exports', code)(id => id === 'next/navigation' ? navigation : id.endsWith('/validate.js') ? { isUuid } : {}, loaded, loaded.exports);
  const page = (path, query = {}) => loaded.exports.default({ params: Promise.resolve({ path }), searchParams: Promise.resolve(query) });
  const uuid = '12345678-1234-4234-8234-123456789abc';
  for (const tail of [[], ['new'], [uuid]]) {
    await assert.rejects(page(['video', ...tail]), { message: `redirect:/app/music/videos${tail.length ? `/${tail[0]}` : ''}` });
  }
  await assert.rejects(page(['video', 'new'], { song: uuid }), { message: `redirect:/app/music/videos/new?song=${uuid}` });
  await assert.rejects(page(['video', 'new'], { song: 'bad' }), { message: 'redirect:/app/music/videos/new' });
  for (const path of [['video', 'invalid'], ['video', 'new', 'extra'], ['unknown']]) await assert.rejects(page(path), { message: '404' });
});

test('default music metadata uses plain product copy', () => {
  const messages = read('lib/i18n/musicEnglish.mjs');
  assert.match(messages, /"music.meta.preview": "Music"/);
  assert.match(messages, /"music.meta.previewDescription": "Make and organise your music on Veyrnox.ai\."/);
});

test('video phase appears once inside a mounted polite live wrapper', () => {
  const video = read('app/veyrnox/_components/music/video/VideoDetail.jsx');
  assert.equal((video.match(/app\.music\.video\.phase\.\$\{d\.phase\}/g) || []).length, 1);
  assert.match(video, /<div aria-live="polite">\s*<h2 id="video-state"/);
});

test('audio bar omits the remaining-time span until duration is known', () => {
  const bar = read('app/veyrnox/_components/AudioBar.jsx');
  assert.match(bar, /const remaining = remainingClock\(state.time, state.duration\)/);
  assert.match(bar, /\{remaining \? <span[^>]*>\{remaining\}<\/span> : null\}/);
});
