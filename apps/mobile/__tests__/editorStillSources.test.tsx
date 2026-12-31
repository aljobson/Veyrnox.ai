import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { needsStillFiles, useStillSources } from '../src/components/editor/useStillSources';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

type Consume = (sources: Record<string, string>) => Promise<void>;
const mockRuns: { timeline: Timeline; signal: AbortSignal; consume: Consume; ended: boolean }[] = [];
let mockFails = false;
jest.mock('../src/lib/editorExportSources', () => ({ withEditorExportSources: async (request: { timeline: Timeline; signal: AbortSignal }, consume: Consume) => {
    const run = { timeline: request.timeline, signal: request.signal, consume, ended: false }; mockRuns.push(run);
    if (mockFails) { run.ended = true; return { ok: false, code: 'offline' }; }
    await consume({ m: 'file:///run/m.mp4' }); run.ended = true;
    return { ok: true, value: undefined };
} }));

const clip: Clip = { id: 'v1', start: 0, len: 90, mediaId: 'm', in: 0, volume: 1, trackId: 'video-0' };
const timeline = (change: object = {}) => { const base = emptyTimeline(); return { ...base, media: { m: { id: 'm', kind: 'video', frames: 900, hasAudio: true } }, video: [{ ...clip, ...change }] } as Timeline; };
const turned = { mask: 'circle', maskSettings: { x: .5, y: .5, width: .5, height: .5, rotation: 30, feather: 0, inverted: false } };

test('only a streamed clip with something the moving preview cannot draw needs its file', () => {
    expect(needsStillFiles(timeline(turned), 10, {})).toEqual(['m']);
    expect(needsStillFiles(timeline({ blend: 'screen' }), 10, {})).toEqual(['m']);
    expect(needsStillFiles(timeline({ effect: { type: 'vhs', intensity: 1 } }), 10, {})).toEqual(['m']);
    expect(needsStillFiles(timeline(turned), 10, { m: 'file:///here.mp4' })).toEqual([]);
    expect(needsStillFiles(timeline(), 10, {})).toEqual([]);
    expect(needsStillFiles(timeline({ mask: 'circle' }), 10, {})).toEqual([]);
    expect(needsStillFiles(timeline(turned), 200, {})).toEqual([]);
});

describe('fetching the files', () => {
    let root: Root, seen: Readonly<Record<string, string>>;
    const local = { other: 'file:///other.mp4' };
    function Harness({ tl, frame, enabled }: { tl: Timeline; frame: number; enabled: boolean }) {
        seen = useStillSources({ enabled, api: { request: jest.fn() }, account: 'u', project: 'p', beginTask: () => ({ user: 'u', current: () => true }) as never, timeline: tl, frame, localMediaUris: local });
        return null;
    }
    const render = (tl: Timeline, frame: number, enabled = true) => act(async () => root.render(<Harness tl={tl} frame={frame} enabled={enabled} />));
    const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
    beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); mockRuns.length = 0; mockFails = false; root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

    test('a pause on such a clip fetches it once, and only what is on screen', async () => {
        const tl = timeline(turned), both = { ...tl, video: [...tl.video, { ...clip, id: 'v2', start: 90, mediaId: 'later' }] } as Timeline;
        await render(both, 10); expect(mockRuns).toHaveLength(0);
        await wait(600); expect(mockRuns).toHaveLength(1);
        expect(mockRuns[0].timeline.video.map(v => v.id)).toEqual(['v1']); expect(mockRuns[0].timeline.audio).toEqual([]);
        expect(seen).toEqual({ ...local, m: 'file:///run/m.mp4' });
        await render(both, 20); await wait(600); expect(mockRuns).toHaveLength(1);
    });
    test('the files stay while the video plays and go when the preview closes', async () => {
        await render(timeline(turned), 10); await wait(600);
        await render(timeline(turned), 30, false); expect(mockRuns[0].ended).toBe(false);
        await act(async () => root.unmount()); expect(mockRuns[0].ended).toBe(true);
        root = createRoot();
    });
    test('moving on before the wait is over fetches nothing', async () => {
        await render(timeline(turned), 10); await wait(200); await render(timeline(turned), 10, false); await wait(1000);
        expect(mockRuns).toHaveLength(0); expect(seen).toBe(local);
    });
    test('a failed fetch leaves the moving preview in place and is not repeated for every frame', async () => {
        mockFails = true; await render(timeline(turned), 10); await wait(600); await render(timeline(turned), 11); await wait(600);
        expect(mockRuns).toHaveLength(1); expect(seen).toBe(local);
    });
});
