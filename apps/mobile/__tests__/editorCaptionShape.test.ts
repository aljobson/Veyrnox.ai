import { captionCanSplit, captionMerge, captionNeighbour, captionSplit, captionsCase, captionsRegroup, captionsWithoutPunctuation } from '../src/lib/editorCaptionShape';
import type { CaptionResult } from '../src/lib/editorCaptionEdit';
import { emptyTimeline, splitClip, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

/** One caption whose words each last 10 frames, back to back. */
const cue = (id: string, start: number, words: string[]) => ({
    id, text: words.join(' '), start, len: words.length * 10, trackId: 'text-1', x: .5, y: .8, size: 8, caption: true, wordsEstimated: false,
    words: words.map((text, i) => ({ text, start: i * 10, len: 10 })),
}) as unknown as TextClip;
function project(...text: TextClip[]): Timeline {
    const base = emptyTimeline(), trackId = base.tracks.find(track => track.kind === 'text')!.id;
    return { ...base, seq: 20, text: text.map(c => ({ ...c, trackId })) };
}
const ok = (result: CaptionResult) => { if ('refused' in result) throw new Error(result.refused.key); return result.timeline; };
const texts = (tl: Timeline) => [...tl.text].sort((a, b) => a.start - b.start).map(c => c.text);
const wordsAt = (tl: Timeline) => tl.text.flatMap(c => (c as any).words.map((w: any) => [w.text, w.start + c.start])).sort((a: any, b: any) => a[1] - b[1]);

const start = project(cue('t1', 0, ['So', 'I', 'was']), cue('t2', 30, ['just', 'sitting']), cue('t3', 200, ['Later.']));

test('merging up or down joins the words, the time and each word\'s own timing', () => {
    const down = ok(captionMerge(start, 't1', 'down')), up = ok(captionMerge(start, 't2', 'up'));
    for (const next of [down, up]) {
        expect(texts(next)).toEqual(['So I was just sitting', 'Later.']);
        expect(next.text.find(c => c.id === 't1')).toMatchObject({ start: 0, len: 50 });
        expect(wordsAt(next)).toEqual(wordsAt(start));
    }
    expect(captionNeighbour(start, 't1', 'up')).toBeUndefined();
    expect(captionMerge(start, 't3', 'down')).toHaveProperty('refused');
});

test('a split falls on the word under the playhead, or the middle when the playhead is elsewhere', () => {
    expect(texts(ok(captionSplit(start, 't1', 10)))).toEqual(['So', 'I was', 'just sitting', 'Later.']);
    const middle = ok(captionSplit(start, 't1', 500));
    expect(texts(middle).slice(0, 2)).toEqual(['So I', 'was']);
    expect(new Set(middle.text.map(c => c.id)).size).toBe(4);
    expect(wordsAt(middle)).toEqual(wordsAt(start));
    expect(captionSplit(start, 't3', 0)).toHaveProperty('refused');
});

test('letter case and punctuation change every caption, its words too, and leave titles alone', () => {
    const title = { ...cue('t9', 0, ['My', 'Title!']), caption: undefined, words: undefined, wordsEstimated: undefined } as unknown as TextClip;
    const tl = project(cue('t1', 0, ['Don\'t', 'pay', '3.50,', 'ok?']), JSON.parse(JSON.stringify(title)));
    const upper = ok(captionsCase(tl, 'upper'));
    expect(upper.text.find(c => c.id === 't1')!.text).toBe('DON\'T PAY 3.50, OK?');
    expect(wordsAt({ ...upper, text: upper.text.filter(c => c.caption) }).map((w: any) => w[0])).toEqual(['DON\'T', 'PAY', '3.50,', 'OK?']);
    expect(upper.text.find(c => c.id === 't9')!.text).toBe('My Title!');
    expect(ok(captionsCase(tl, 'title')).text.find(c => c.id === 't1')!.text).toBe('Don\'t Pay 3.50, Ok?');
    expect(ok(captionsWithoutPunctuation(tl)).text.find(c => c.id === 't1')!.text).toBe('Don\'t pay 3.50 ok');
});

test('words at a time regroups across captions but never across a pause, and keeps every word in place', () => {
    expect(texts(ok(captionsRegroup(start, 1)))).toEqual(['So', 'I', 'was', 'just', 'sitting', 'Later.']);
    const four = ok(captionsRegroup(start, 4));
    expect(texts(four)).toEqual(['So I was just', 'sitting', 'Later.']);
    expect(wordsAt(four)).toEqual(wordsAt(start));
    expect(texts(ok(captionsRegroup(ok(captionsRegroup(start, 1)), 8)))).toEqual(['So I was just sitting', 'Later.']);
    expect(captionsRegroup(start, 0)).toHaveProperty('refused');
});

test('a locked caption track refuses every change', () => {
    const tl = { ...start, tracks: start.tracks.map(track => ({ ...track, locked: true })) };
    for (const run of [() => captionMerge(tl, 't1', 'down'), () => captionSplit(tl, 't1', 10), () => captionsCase(tl, 'upper'), () => captionsRegroup(tl, 2)])
        expect(run()).toEqual({ refused: { key: 'editorCaptionTools.locked' } });
});

test('a caption already split on the timeline is reshaped from the words in each half, never doubled', () => {
    const whole = project(cue('t1', 0, ['one', 'two', 'three', 'four', 'five', 'six']));
    const halves = splitClip(whole, { track: 'text', id: 't1' }, 30)!, second = halves.text.find(c => c.id !== 't1')!.id;
    expect(texts(ok(captionMerge(halves, 't1', 'down')))).toEqual(['one two three four five six']);
    expect(texts(ok(captionsRegroup(halves, 2)))).toEqual(['one two', 'three four', 'five six']);
    expect(wordsAt(ok(captionsRegroup(halves, 2)))).toEqual(wordsAt(whole));
    const again = ok(captionSplit(halves, second, 40));
    expect(again.text.filter(c => c.id !== 't1').map(c => c.text)).toEqual(['four', 'five six']);
});

test('Split is offered only for a caption with two or more words', () => {
    expect(start.text.map(captionCanSplit)).toEqual([true, true, false]);
});
