const { execFileSync } = require('child_process');
const { resolve } = require('path');
const { pathToFileURL } = require('url');
import { augmentMusicStyle, buildMusicLyricSelectionPrompt, MUSIC_LYRIC_ASSISTANT_PROMPT_MAX, MUSIC_LYRIC_ASSISTANT_REQUEST_MAX,
    MUSIC_REPLACEMENT_END, MUSIC_REPLACEMENT_START, MUSIC_STYLE_DETAILS, musicWritingReferences, replaceMusicLyricSelection } from '../src/lib/music/musicWriting';
import { expandMusicStyle } from '../src/lib/music/musicStyleDirection';
import { EMPTY_MUSIC_SMART_DIRECTION, mergeSmartDirectionText } from '../src/components/music/MusicSmartDirectionControls';
// The web modules run in Node so they use their own module resolver; the mobile mirror must give byte-identical output.
const verse = '[Verse]\nUnder the city lights\nI keep a quiet heart\r\n[Chorus]\nWe run into the night\n';
const long = `${'Line of words that rhyme with time\n'.repeat(120)}`.slice(0, 3200);
const cases = {
    augment: [['', 500], ['warm piano', 500], ['  warm piano  ', 500], ['x'.repeat(480), 500],
        ['wide stereo space with a close, intimate centre; A RESTRAINED OPENING THAT GROWS INTO A CLEAR FINAL LIFT', 500],
        ['wide stereo space with a close, intimate centre; a restrained opening that grows into a clear final lift; organic transients, gentle saturation and an uncluttered low end; short room ambience with one memorable instrumental motif', 500]],
    references: [[verse, 0, 0], [verse, 30, 30], [verse, 8, 29], ['the lights', 10, 10], ['café crème', 10, 10], ['', 0, 0],
        ['  ...  ', 3, 3], ['into the blue', 99, -4], ['hearts', 6, 6], ['memory', 'x', undefined]],
    prompts: [{ lyrics: verse, selectionStart: 8, selectionEnd: 29, request: 'Make it brighter' },
        { lyrics: verse, selectionStart: 8, selectionEnd: 29, request: `  ${'r'.repeat(400)}\r\n` },
        { lyrics: verse, selectionStart: 0, selectionEnd: 0, request: 'x' }, { lyrics: verse, selectionStart: 3, selectionEnd: 9, request: '   ' },
        { lyrics: verse, selectionStart: 1.5, selectionEnd: 9, request: 'x' }, { lyrics: long, selectionStart: 1500, selectionEnd: 1600, request: 'Tighten' },
        { lyrics: long, selectionStart: 2990, selectionEnd: 3150, request: 'End' }, { lyrics: 'a\r\nb\rc', selectionStart: 0, selectionEnd: 5, request: 'Fix' }],
    replace: [[verse, 8, 29, 'New line'], [verse, 0, 0, 'x'], [verse, 5, 2, 'x'], [verse, 0, 3, ''], ['abc', 0, 3, 'x'.repeat(10), 5],
        ['abc', 1, 4, 'x'], ['abc', 1, 2, 'Z', 0]],
};
const script = `
const writing = await import(${JSON.stringify(pathToFileURL(resolve('../../app/veyrnox/_components/music/musicWriting.js')).href)});
const handoff = await import(${JSON.stringify(pathToFileURL(resolve('../../app/veyrnox/_components/music/musicLyricHandoff.js')).href)});
const cases = JSON.parse(process.argv[1]);
process.stdout.write(JSON.stringify({
  constants: [writing.MUSIC_LYRIC_ASSISTANT_REQUEST_MAX, writing.MUSIC_LYRIC_ASSISTANT_PROMPT_MAX, handoff.MUSIC_REPLACEMENT_START, handoff.MUSIC_REPLACEMENT_END],
  augment: cases.augment.map(args => writing.augmentMusicStyle(...args)),
  references: cases.references.map(args => writing.musicWritingReferences(...args)),
  prompts: cases.prompts.map(args => writing.buildMusicLyricSelectionPrompt(args)),
  replace: cases.replace.map(args => handoff.replaceMusicLyricSelection(...args)),
}));`;
test('mobile lyric writing helpers match the web modules byte for byte', () => {
    const web = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script, JSON.stringify(cases)],
        { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } }));
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const mobile = {
        constants: [MUSIC_LYRIC_ASSISTANT_REQUEST_MAX, MUSIC_LYRIC_ASSISTANT_PROMPT_MAX, MUSIC_REPLACEMENT_START, MUSIC_REPLACEMENT_END],
        augment: cases.augment.map(args => (augmentMusicStyle as any)(...args)),
        references: cases.references.map(args => (musicWritingReferences as any)(...args)),
        prompts: cases.prompts.map(args => buildMusicLyricSelectionPrompt(args)),
        replace: cases.replace.map(args => (replaceMusicLyricSelection as any)(...args)),
    };
    /* eslint-enable @typescript-eslint/no-explicit-any */
    expect(mobile).toEqual(web);
    expect(web.prompts.filter(Boolean)).toHaveLength(5);
    expect(web.prompts[5].length).toBeLessThanOrEqual(MUSIC_LYRIC_ASSISTANT_PROMPT_MAX);
    expect(web.prompts[5]).toContain(long.slice(0, 3000));
    expect(web.replace[0]).toContain('New line');
});
test('Expand style between Smart direction chips matches web: one direction block, always last, still clearable', () => {
    const max = 500, pop = { ...EMPTY_MUSIC_SMART_DIRECTION, genre: 'Pop' }, calm = { ...pop, mood: 'Calm' };
    const chain = `
const direction = await import(${JSON.stringify(pathToFileURL(resolve('../../app/veyrnox/_components/music/musicStyleDirection.js')).href)});
const writing = await import(${JSON.stringify(pathToFileURL(resolve('../../app/veyrnox/_components/music/musicWriting.js')).href)});
const [max, pop, calm, empty] = JSON.parse(process.argv[1]);
const expand = s => direction.replaceMusicStyleText(s, writing.augmentMusicStyle(direction.splitMusicStyleDirection(s).text, max), max);
const steps = []; let s = 'Lo-fi piano';
for (const step of [s => direction.mergeMusicStyleDirection(s, pop, max), expand, s => direction.mergeMusicStyleDirection(s, calm, max), expand,
    s => direction.mergeMusicStyleDirection(s, empty, max)]) steps.push(s = step(s));
process.stdout.write(JSON.stringify(steps));`;
    const web: string[] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', chain, JSON.stringify([max, pop, calm, EMPTY_MUSIC_SMART_DIRECTION])],
        { encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } }));
    const mobile: string[] = []; let s = 'Lo-fi piano';
    for (const step of [(v: string) => mergeSmartDirectionText(v, pop, max), (v: string) => expandMusicStyle(v, max),
        (v: string) => mergeSmartDirectionText(v, calm, max), (v: string) => expandMusicStyle(v, max),
        (v: string) => mergeSmartDirectionText(v, EMPTY_MUSIC_SMART_DIRECTION, max)]) mobile.push(s = step(s));
    expect(mobile).toEqual(web);
    for (const step of mobile.slice(0, 4)) {
        expect(step.match(/\[Smart direction:/g)).toHaveLength(1);
        expect(step).toMatch(/\n\[Smart direction: [^\]]*\]$/);
    }
    expect(mobile[3]).toMatch(/\n\[Smart direction: Genre: Pop; Mood: Calm\]$/);
    expect(mobile[4]).not.toContain('Smart direction');
    expect(mobile[4]).toBe(`Lo-fi piano; ${MUSIC_STYLE_DETAILS[0]}; ${MUSIC_STYLE_DETAILS[1]}`);
});
