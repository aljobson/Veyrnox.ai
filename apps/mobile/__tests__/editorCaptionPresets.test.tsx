import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { CaptionPresetSection, captionNear, sampleWords } from '../src/components/editor/tools/CaptionPresetSection';
import type { CaptionActions } from '../src/components/editor/tools/useCaptionActions';
import { importCaptionText, captionsPreset, captionsWords, captionTextEdit, wordsClear } from '../src/lib/editorCaptionEdit';
import { CAPTION_PRESETS, captionPresetOf } from '../src/lib/editorCaptionPresets';
import { emptyTimeline, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';
import { readPicture } from '../src/lib/videoStrip';
import { captionPresentation } from '../../../app/veyrnox/_lib/editorWords.mjs';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { webSequenceV3 } from './fixtures/webSequenceV3';

jest.mock('../src/lib/videoStrip', () => ({ ...jest.requireActual('../src/lib/videoStrip'), readPicture: jest.fn() }));
const read = jest.mocked(readPicture);
const captioned = (): Timeline => {
    const made = importCaptionText(emptyTimeline(), '1\n00:00:00,000 --> 00:00:02,000\nHello big world\n\n2\n00:00:03,000 --> 00:00:04,000\nBye', 'a.srt');
    if (!('timeline' in made)) throw new Error('fixture'); return made.timeline;
};
const after = (result: ReturnType<typeof captionsPreset>) => { if (!('timeline' in result)) throw new Error('refused'); expect(validateSequence(result.timeline)).toBeNull(); return result.timeline; };

test('every preset is a valid look of its own, and is recognised after it is applied', () => {
    expect(new Set(CAPTION_PRESETS.map(preset => preset.id)).size).toBe(16);
    for (const preset of CAPTION_PRESETS) expect(after(captionsPreset(captioned(), preset)).text.map(captionPresetOf)).toEqual([preset.id, preset.id]);
});

test('a look that follows the speech times the words of captions that have none, and leaves real timing alone', () => {
    const tl = captioned(), karaoke = CAPTION_PRESETS.find(preset => preset.id === 'karaoke')!;
    const [first] = after(captionsPreset(tl, karaoke)).text;
    expect(first.words?.map(word => word.text)).toEqual(['Hello', 'big', 'world']); expect(first.wordsEstimated).toBe(true);
    expect(captionPresentation(first, 25).ranges).toHaveLength(2);
    const real = { ...first, wordsEstimated: false, words: first.words!.map((word, index) => index === 2 ? { ...word, len: word.len - 5 } : word) };
    expect(after(captionsPreset({ ...tl, text: [real, tl.text[1]] }, karaoke)).text[0]).toMatchObject({ words: real.words, wordsEstimated: false });
});

describe('retyping a caption that follows the speech', () => {
    const karaoke = CAPTION_PRESETS.find(preset => preset.id === 'karaoke')!;
    const spoken = () => { const tl = after(captionsPreset(captioned(), karaoke)), [first, second] = tl.text;
        return { ...tl, text: [{ ...first, wordsEstimated: false, words: first.words!.map((word, index) => index === 2 ? { ...word, len: word.len - 5 } : word) }, second] }; };
    test('mending a typo keeps the moment of every word', () => {
        const tl = spoken(), [first] = after(captionTextEdit(tl, tl.text[0].id, 'Hello bigger world')).text;
        expect(first.words).toEqual(tl.text[0].words!.map((word, index) => index === 1 ? { ...word, text: 'bigger' } : word)); expect(first.wordsEstimated).toBe(false);
    });
    test('more or fewer words are spread again, and a plain look stays without timing', () => {
        const tl = spoken(), id = tl.text[0].id, [first] = after(captionTextEdit(tl, id, 'Hello world')).text;
        expect(first.words?.map(word => word.text)).toEqual(['Hello', 'world']); expect(first.wordsEstimated).toBe(true);
        const plain = after(captionsPreset(tl, CAPTION_PRESETS[0])); expect(after(captionTextEdit(plain, id, 'Hello world')).text[0].words).toEqual([]);
        expect(captionTextEdit(tl, id, ' ')).toHaveProperty('refused');
    });
    test('is never refused because the timing would not fit in the project', () => {
        const tl = spoken(), full = { ...tl, text: [{ ...tl.text[0], words: [] }, ...Array.from({ length: 29 }, (_, index) => ({ ...tl.text[1], id: `t${index + 20}`, start: 100 + index, words: [], text: 'x' }))] };
        const room = 29990 - new TextEncoder().encode(JSON.stringify(full)).byteLength;
        const padded = full.text.map((item, index) => ({ ...item, text: index && room > (index - 1) * 900 ? 'x'.repeat(Math.min(900, room - (index - 1) * 900)) : item.text }));
        const edit = after(captionTextEdit({ ...full, text: padded }, padded[0].id, 'Hello big'));
        expect(edit.text[0]).toMatchObject({ text: 'Hello big', words: [] });
    });
});

test('a look too big for the project says so in terms of captions, and changes nothing', () => {
    const tl = captioned(), text = Array.from({ length: 100 }, (_, index) => ({ ...tl.text[0], id: `t${index + 1}`, start: index * 60, text: 'one two three four five six seven eight' }));
    expect(captionsPreset({ ...tl, seq: 200, text }, CAPTION_PRESETS.find(preset => preset.id === 'karaoke')!)).toEqual({ refused: { key: 'editorCaptionTools.tooManyCaptions' } });
});

test('a caption too short to time its words still takes the look', () => {
    const tl = captioned(), text = tl.text.map(item => ({ ...item, len: 2, text: 'One two three four' }));
    expect(after(captionsWords({ ...tl, text }, { mode: 'karaoke' })).text[0]).toMatchObject({ wordStyle: { mode: 'karaoke' }, text: 'One two three four' });
});

test('a caption nobody has styled reads as Clean, and as Highlight once its words are timed', () => {
    const [plain] = captioned().text; expect(captionPresetOf({ ...plain, style: undefined })).toBe('clean');
    expect(captionPresetOf({ style: { strokeWidth: 3 }, words: [{ text: 'Hello', start: 0, len: 5 }] } as TextClip)).toBe('highlight');
});

test('a card shows a few whole words of the caption on screen, else of the next one', () => {
    expect(sampleWords('Hello big wide world')).toEqual(['Hello', 'big', 'wide']); expect(sampleWords('Hello internationalisation a')).toEqual(['Hello']); expect(sampleWords('Donaudampfschifffahrt')).toEqual(['Donaudampfschifffahrt']); expect(sampleWords('  ')).toEqual(['']);
    const { text } = captioned(); expect(captionNear(text, 10)?.text).toBe('Hello big world'); expect(captionNear(text, 70)?.text).toBe('Bye'); expect(captionNear(text, 999)?.text).toBe('Bye');
});

describe('on the person’s own video', () => {
    let root: Root;
    const links = { request: jest.fn() } as never, actions = { busy: false, preset: jest.fn() } as unknown as CaptionActions;
    const render = (timeline: Timeline, uris: Record<string, string>) => act(async () => root.render(<CaptionPresetSection timeline={timeline} captions={timeline.text.filter(item => item.caption)} actions={actions}
        pictures={{ uris, links, cacheKey: 'p', playhead: () => 0 }} />));
    const pictures = () => root.container.queryAll(node => node.props.testID === 'preset-picture');
    beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; read.mockReset(); root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); });

    test('one frame is read once and drawn behind all sixteen looks', async () => {
        const timeline = webSequenceV3(), frame = { requestedTime: 0 };
        read.mockResolvedValue(frame as never); await render(timeline, { [timeline.video[0].mediaId!]: 'file:///clip.mp4' });
        expect(read).toHaveBeenCalledTimes(1); expect(read.mock.calls[0][0]).toBe('file:///clip.mp4'); expect(pictures().length).toBeGreaterThanOrEqual(16);
    });

    test('the look already on can be tapped again only when a caption has lost its timing', async () => {
        const timed = after(captionsPreset(captioned(), CAPTION_PRESETS.find(preset => preset.id === 'karaoke')!));
        const tap = async (timeline: Timeline) => { await render(timeline, {}); const card = root.container.queryAll(node => node.props.accessibilityLabel === 'Karaoke' && typeof node.props.onClick === 'function')[0];
            expect(card.props.accessibilityState.selected).toBe(true); await act(async () => card.props.onClick({ nativeEvent: {} })); };
        await tap(timed); expect(actions.preset).not.toHaveBeenCalled();
        await tap(after(wordsClear(timed, timed.text[0].id))); expect(actions.preset).toHaveBeenCalledTimes(1);
    });

    test('an unreadable file leaves the looks usable on a plain card, and leaving stops the read', async () => {
        const timeline = webSequenceV3(); read.mockRejectedValue(new Error('video_unreadable')); await render(timeline, { [timeline.video[0].mediaId!]: 'file:///clip.mp4' });
        expect(pictures()).toHaveLength(0); expect(root.container.queryAll(node => node.props.accessibilityLabel === 'Neon' && typeof node.props.onClick === 'function')).toHaveLength(1);
        const signal = read.mock.calls[0][2]; expect(signal.aborted).toBe(false); await act(async () => root.render(<></>)); expect(signal.aborted).toBe(true);
    });
});
