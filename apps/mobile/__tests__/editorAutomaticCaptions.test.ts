import { insertAutomaticCaptions, type EditorSpeechSegment } from '../src/lib/editorSpeechNative';
import { emptyTimeline, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';
import { validateTimeline } from '../../../app/veyrnox/_lib/editorTimeline.mjs';

const timeline = (): Timeline => ({ ...emptyTimeline(), fps: 30 });
const transcript = (segments: readonly EditorSpeechSegment[]) => ({ locale: 'en-US', onDevice: true as const, text: '', segments });
const word = (text: string, startMs: number, durationMs: number): EditorSpeechSegment => ({ text, startMs, durationMs });
function captions(segments: readonly EditorSpeechSegment[], base = timeline()): TextClip[] {
    const next = insertAutomaticCaptions(base, transcript(segments));
    if ('refused' in next) throw new Error(`refused: ${next.refused}`);
    expect(validateTimeline(next)).toBeNull();
    return next.text;
}
/** Every word and caption starts at or after the end of the one before it. */
function expectInOrder(items: TextClip[]) {
    const spans = items.flatMap(item => (item.words ?? []).map(w => ({ from: item.start + w.start, to: item.start + w.start + w.len })));
    spans.forEach((span, i) => { expect(span.to).toBeGreaterThan(span.from); if (i) expect(span.from).toBeGreaterThanOrEqual(spans[i - 1].to); });
    items.forEach((item, i) => { if (i) expect(item.start).toBeGreaterThanOrEqual(items[i - 1].start + items[i - 1].len); });
}

test('captions words that run straight on from each other', () => {
    // "to" starts at 14.1 frames and lasts 3.5: rounded separately it ends at 18, a frame after "my" begins.
    const items = captions([word('Welcome', 20, 450), word('to', 470, 117), word('my', 587, 150), word('coffee', 737, 383), word('test', 1_120, 517)]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ caption: true, text: 'Welcome to my coffee test', start: 1, len: 48, wordsEstimated: false });
    expectInOrder(items);
});

test('never refuses ordinary speech, whatever the word lengths', () => {
    let seed = 7; const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
    for (let run = 0; run < 300; run++) {
        let at = Math.floor(random() * 900);
        const segments = Array.from({ length: 40 }, (_, i) => {
            const length = 60 + Math.floor(random() * 540), value = word(`w${i}`, at, length);
            at += length + (random() < .2 ? Math.floor(random() * 1_200) : 0);
            return value;
        });
        const items = captions(segments);
        expect(items.flatMap(item => item.words ?? []).map(w => w.text)).toEqual(segments.map(s => s.text));
        expectInOrder(items);
    }
});

test('keeps words shorter than a frame, each on its own frame', () => {
    const items = captions([word('a', 100, 5), word('b', 105, 5), word('c', 110, 5)]);
    expect(items[0].words?.map(w => w.text)).toEqual(['a', 'b', 'c']);
    expectInOrder(items);
});

test('ends a word where the next begins when the recogniser overlaps them', () => {
    const items = captions([word('first', 0, 900), word('second', 600, 400)]);
    expect(items[0].words).toEqual([{ text: 'first', start: 0, len: 18 }, { text: 'second', start: 18, len: 12 }]);
});

test('keeps a real pause between words', () => {
    expect(captions([word('one', 0, 300), word('two', 1_000, 300)])[0].words)
        .toEqual([{ text: 'one', start: 0, len: 9 }, { text: 'two', start: 30, len: 9 }]);
});

test('starts a new caption after a pause, so no words show before they are spoken', () => {
    const items = captions([word('Stop.', 0, 500), word('Now', 2_500, 300), word('go', 2_800, 300)]);
    expect(items.map(({ text, start, len }) => ({ text, start, len }))).toEqual([{ text: 'Stop.', start: 0, len: 15 }, { text: 'Now go', start: 75, len: 18 }]);
});

test('keeps words timed at or past the end of a ten-minute project', () => {
    const items = captions([word('so', 599_400, 200), word('good', 599_700, 320), word('bye', 599_990, 5), word('now', 600_200, 100)]);
    expect(items.flatMap(item => item.words ?? []).map(w => w.text)).toEqual(['so', 'good', 'bye', 'now']);
    expect(Math.max(...items.map(item => item.start + item.len))).toBe(18_000);
    expectInOrder(items);
});

test('keeps every word inside the clip, even one timed at or after its last frame', () => {
    const result = insertAutomaticCaptions(timeline(), transcript([word('hello', 12_200, 400), word('there', 12_990, 10), word('now', 13_200, 200)]), 390);
    if ('refused' in result) throw new Error(result.refused);
    expect(result.text.flatMap(item => item.words ?? []).map(w => w.text)).toEqual(['hello', 'there', 'now']);
    expect(Math.max(...result.text.map(item => item.start + item.len))).toBe(390);
    expectInOrder(result.text);
});

test('reports speech too long to save as too large, not as a failure or a full track', () => {
    const minutes = (count: number) => transcript(Array.from({ length: count * 150 }, (_, i) => word('hello', i * 400, 400)));
    expect(insertAutomaticCaptions(timeline(), minutes(3))).toMatchObject({ text: { length: 57 } });
    expect(insertAutomaticCaptions(timeline(), minutes(5))).toEqual({ refused: 'tooLarge' });
});

test('says why captions could not be added', () => {
    const open = timeline(), speech = transcript([word('hello', 0, 400)]);
    const locked = { ...open, tracks: open.tracks.map(track => track.kind === 'text' ? { ...track, locked: true } : track) };
    const phrases = transcript(Array.from({ length: 151 }, (_, i) => word(`p${i}`, i * 3_900, 500)));
    expect(insertAutomaticCaptions(open, transcript([]))).toEqual({ refused: 'empty' });
    expect(insertAutomaticCaptions(locked, speech)).toEqual({ refused: 'locked' });
    expect(insertAutomaticCaptions(open, phrases)).toEqual({ refused: 'tooLarge' });
    const nearlyFull = { ...open, text: captions(phrases.segments.slice(0, 149)), seq: 149 };
    expect(insertAutomaticCaptions(nearlyFull, speech)).toMatchObject({ text: { length: 150 } });
    expect(insertAutomaticCaptions(nearlyFull, transcript(phrases.segments.slice(0, 2)))).toEqual({ refused: 'full' });
});
