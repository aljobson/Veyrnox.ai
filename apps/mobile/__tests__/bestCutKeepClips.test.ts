import { buildBestCutPlanResult, validateBestCutPlan, type BestCutInput, type BestCutPreset } from '../src/lib/bestCutPlan';
import { keepSilentClips, silentReserveSeconds } from '../src/lib/bestCutKeepClips';
import { bestCutOutputPlans } from '../src/lib/bestCutOutputs';
import { fitToClip } from '../src/lib/bestCutFlow';
import { applyBestCut, bestCutBefore } from '../src/lib/applyBestCut';

const clip = (id: string, duration: number) => ({ duration, media: { id, name: id, kind: 'video' as const, frames: Math.floor(duration * 30), hasAudio: true, width: 0, height: 0 } });
/** One different word per entry, each 0.3 s long, so nothing counts as a retake. */
const spoken = (id: string, duration: number, starts: number[]): BestCutInput => ({ mediaId: id, analysis: {
    version: 1, assetId: id, duration, provider: 'fal-scribe-v2', transcript: 'words', language: 'en',
    chunks: starts.map((start, i) => ({ start, end: start + .3, text: `${id}word${i}` })),
} });
function film(clips: ReturnType<typeof clip>[], inputs: BestCutInput[], { preset = 'balanced', script = '' }: { preset?: BestCutPreset; script?: string } = {}) {
    const silent = clips.filter(c => !inputs.some(i => i.mediaId === c.media.id));
    const planned = buildBestCutPlanResult(inputs, script, preset, 30, false, false, 'natural', silentReserveSeconds(silent));
    if (!planned.ok) throw new Error(planned.code);
    const kept = keepSilentClips(planned.plan, inputs, clips, silent.map(c => c.media.id), preset)!;
    expect(validateBestCutPlan(kept.plan, kept.inputs)).toBe(true);
    return { ...kept, planned: planned.plan, seconds: (id: string) => kept.plan.ranges.filter(r => r.mediaId === id).reduce((n, r) => n + r.to - r.from, 0) / 30,
        order: kept.plan.ranges.map(r => r.mediaId).filter((id, i, all) => id !== all[i - 1]) };
}
const every = (step: number, count: number) => Array.from({ length: count }, (_, i) => 1 + i * step);

test('a long talk still leaves two seconds for each clip without speech', () => {
    const clips = [clip('talk', 120), ...[1, 2, 3].map(n => clip(`quiet${n}`, 20))];
    const result = film(clips, [spoken('talk', 120, every(.35, 300))]);
    expect(result.order).toEqual(['talk', 'quiet1', 'quiet2', 'quiet3']);
    for (const id of ['quiet1', 'quiet2', 'quiet3']) expect(result.seconds(id)).toBeGreaterThanOrEqual(2);
    expect(result.plan.warnings).toContain('output_limit_reached');
});
test('ten sections of speech do not push out nine clips without speech', () => {
    const clips = [...Array.from({ length: 9 }, (_, i) => clip(`quiet${i}`, 5)), clip('talk', 40)];
    const result = film(clips, [spoken('talk', 40, every(3, 10))]);
    expect(result.plan.ranges).toHaveLength(19);
    expect(result.order).toEqual(clips.map(c => c.media.id));
    const made = applyBestCut(bestCutBefore(clips.map(c => c.media)), result.plan, result.inputs);
    expect(made?.timeline.video).toHaveLength(19);
    expect(made?.captionsOmitted).toBe(false);
});
test('a short clip is whole, a long one without speech is shortened, and fast styles shorten it more', () => {
    const clips = [clip('talk', 8), clip('short', 3), clip('long', 200)], inputs = [spoken('talk', 8, every(.35, 10))];
    expect(film(clips, inputs).seconds('short')).toBe(3);
    expect(film(clips, inputs).seconds('long')).toBe(10);
    expect(film(clips, inputs, { preset: 'punchy' }).seconds('long')).toBe(4);
    expect(film(clips, inputs, { preset: 'vlog' }).seconds('long')).toBe(4);
});
test('a one-word clip is lengthened into silence, never over a word that was cut', () => {
    const clips = [clip('quiet', 5), clip('word', 5)];
    expect(film(clips, [spoken('word', 5, [2])]).seconds('word')).toBe(2);
    const repeated = spoken('word', 5, [1, 2.5]);
    const inputs = [{ ...repeated, analysis: { ...repeated.analysis, chunks: repeated.analysis.chunks.map(c => ({ ...c, text: 'again' })) } }];
    const result = film(clips, inputs);
    const [range] = result.plan.ranges.filter(r => r.mediaId === 'word');
    expect(result.plan.ranges.filter(r => r.mediaId === 'word')).toHaveLength(1);
    expect(range.from).toBeGreaterThanOrEqual(39); // the cut word ends at 1.3 s
});
test.each([[.3], [1.15]])('a clip the server measures slightly longer than the phone does still compiles (word at %s s)', start => {
    const clips = [clip('word', 1.5), clip('quiet', 5)], heard = spoken('word', 1.54, [start]);
    const result = film(clips, [{ ...heard, analysis: fitToClip({ ...heard.analysis, chunks: [{ start, end: start + .38, text: 'hello' }] }, 45) }]);
    expect(applyBestCut(bestCutBefore(clips.map(c => c.media)), result.plan, result.inputs)).not.toBeNull();
});
test('a script that swaps two clips keeps the clip without speech behind the clip it followed', () => {
    const line = (id: string, text: string): BestCutInput => ({ mediaId: id, analysis: { ...spoken(id, 6, []).analysis, chunks: text.split(' ').map((word, i) => ({ start: 1 + i * .35, end: 1.3 + i * .35, text: word })) } });
    const clips = [clip('a', 6), clip('quiet', 4), clip('b', 6)];
    const result = film(clips, [line('a', 'second line of the story.'), line('b', 'first line of the story.')], { script: 'first line of the story.\nsecond line of the story.' });
    expect(result.order).toEqual(['b', 'a', 'quiet']);
});
test('several videos from one recording keep each clip without speech exactly once', () => {
    const clips = [clip('talk', 200), clip('quiet1', 5), clip('quiet2', 5)];
    const result = film(clips, [spoken('talk', 200, every(.35, 500))]);
    const outputs = bestCutOutputPlans(result.plan, result.inputs, 3);
    expect(outputs.length).toBeGreaterThan(1);
    for (const id of ['quiet1', 'quiet2']) expect(outputs.flatMap(o => o.ranges).filter(r => r.mediaId === id)).toHaveLength(1);
});
