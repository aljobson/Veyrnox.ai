import { addTitle, titlePlace } from '../../../app/veyrnox/_lib/editorTitleLayer.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { titlePresetApply, titlePresetInsert, type TextEditResult } from '../src/lib/editorTextEdit';
import { emptyTimeline, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';

const title = (id: string, start: number, extra: Partial<TextClip> = {}): TextClip => ({ id, text: `Title ${id}`, start, len: 90, x: 0.5, y: 0.85, size: 6, trackId: 'text-0', ...extra });
const project = (...text: TextClip[]): Timeline => ({ ...emptyTimeline(), seq: 10, text });
const place = (timeline: Timeline, start = 0, preferred?: string) => titlePlace(timeline, { start, len: 90, y: 0.85, size: 6 }, preferred) as { timeline: Timeline; trackId?: string; y: number };
const done = (result: TextEditResult) => { if (!('timeline' in result)) throw Error(result.refused); expect(validateSequence(result.timeline)).toBeNull(); return result.timeline; };

test('a title with the time to itself keeps the usual track and place', () => {
    const timeline = project(title('t1', 200));
    expect(place(timeline)).toEqual({ timeline, trackId: 'text-0', y: 0.85 });
});

test('a title that shows at the same time as another gets its own track and sits above it', () => {
    const placed = place(project(title('t1', 30)));
    expect(placed.timeline.tracks.filter(track => track.kind === 'text')).toHaveLength(2);
    expect(placed.trackId).toBe(placed.timeline.tracks.at(-1)!.id);
    expect(placed.y).toBeLessThanOrEqual(0.77);
    expect(placed.y).toBeGreaterThan(0.6);
});

test('a free text track is used before a new one is made, and a locked one never is', () => {
    const base = project(title('t1', 0)), extra = { ...base.tracks.find(track => track.kind === 'text')!, id: 'text-9', name: 'Text 2' };
    expect(place({ ...base, tracks: [...base.tracks, extra] })).toMatchObject({ trackId: 'text-9', timeline: { tracks: { length: base.tracks.length + 1 } } });
    expect(place({ ...base, tracks: [...base.tracks, { ...extra, locked: true }] }).trackId).not.toBe('text-9');
});

test('the track a person tapped is used when it has room', () => {
    const base = project(), extra = { ...base.tracks.find(track => track.kind === 'text')!, id: 'text-9', name: 'Text 2' };
    expect(place({ ...base, tracks: [...base.tracks, extra] }, 0, 'text-9').trackId).toBe('text-9');
});

test('a hidden track is not chosen for a title, because it would never show', () => {
    const base = project(title('t1', 0)), extra = { ...base.tracks.find(track => track.kind === 'text')!, id: 'text-9', name: 'Text 2', hidden: true };
    const placed = place({ ...base, tracks: [...base.tracks, extra] });
    expect(placed.trackId).not.toBe('text-9'); expect(placed.trackId).not.toBe('text-0');
    expect(placed.timeline.tracks.find(track => track.id === placed.trackId)).toMatchObject({ kind: 'text', hidden: false });
});

test('a caption at the foot of the picture does not push a title up', () => {
    expect(place(project(title('t1', 0, { caption: true, y: 0.92, size: 4 }))).y).toBe(0.85);
});

test('with every track in use the title is still added, above the others', () => {
    const base = project(title('t1', 0)), text = base.tracks.find(track => track.kind === 'text')!;
    const full = { ...base, tracks: [...base.tracks, ...Array.from({ length: 16 - base.tracks.length }, (_, k) => ({ ...text, id: `text-l${k}`, name: `L${k}`, locked: true }))] };
    const placed = place(full);
    expect(placed.timeline).toBe(full); expect(placed.trackId).toBe('text-0'); expect(placed.y).toBeLessThan(0.85);
});

test('three text styles in a row each land on their own track and height', () => {
    const timeline = [0, 1, 2].reduce(next => done(titlePresetInsert(next, 'Neon heading', 0, 'Your title')), project());
    expect(new Set(timeline.text.map(item => item.trackId)).size).toBe(3);
    expect(new Set(timeline.text.map(item => item.y)).size).toBe(3);
});

test('two plain titles added at the same moment land on their own track and height', () => {
    const add = (timeline: Timeline) => addTitle(timeline, { start: 0, len: 90 }) as Timeline;
    const timeline = add(add(project())); expect(validateSequence(timeline)).toBeNull();
    expect(timeline.text).toHaveLength(2);
    expect(timeline.text[0].trackId).not.toBe(timeline.text[1].trackId); expect(timeline.text[1].y).toBeLessThan(timeline.text[0].y);
    expect(timeline.text[1].id).toBe(`t${timeline.seq}`);
});

test.each(TITLE_STYLES.map(preset => preset.name))('%s restyles the chosen title and keeps its words, time and motion', name => {
    const animation = { in: 'fade', out: 'none', duration: 20 }, before = project(title('t1', 30, { text: 'Morning coffee', y: 0.3, animation } as Partial<TextClip>));
    const next = done(titlePresetApply(before, { track: 'text', id: 't1' }, name)), preset = TITLE_STYLES.find(style => style.name === name)!;
    expect(next.text).toHaveLength(1);
    expect(next.text[0]).toMatchObject({ id: 't1', text: 'Morning coffee', start: 30, len: 90, y: 0.3, trackId: 'text-0', animation, size: preset.size, style: preset.style });
});

test('a left-aligned style moves to the left edge, and a centred one comes back to the middle', () => {
    const chosen = { track: 'text', id: 't1' } as const, left = done(titlePresetApply(project(title('t1', 0)), chosen, 'Lower third'));
    expect(left.text[0].x).toBe(0.08);
    expect(done(titlePresetApply(left, chosen, 'Neon heading')).text[0].x).toBe(0.5);
    expect(done(titlePresetApply(project(title('t1', 0, { x: 0.7 })), chosen, 'Neon heading')).text[0].x).toBe(0.7);
});

test('restyling refuses a locked title and an unknown style', () => {
    const base = project(title('t1', 0)), chosen = { track: 'text', id: 't1' } as const;
    expect(titlePresetApply({ ...base, tracks: base.tracks.map(track => ({ ...track, locked: true })) }, chosen, 'Neon heading')).toEqual({ refused: 'locked' });
    expect(titlePresetApply(base, chosen, 'missing')).toEqual({ refused: 'invalid' });
    expect(titlePresetApply(base, null, 'Neon heading')).toEqual({ refused: 'select' });
});
