import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { needsStillFiles, useStillSources } from '../src/components/editor/useStillSources';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

type Consume = (sources: Record<string, string>) => Promise<void>;
type Run = { timeline: Timeline; signal: AbortSignal; localMediaUris: Record<string, string>; ended: boolean; folder: string };
const mockRuns: Run[] = [];
let mockFails = false;
jest.mock('../src/lib/editorExportSources', () => ({ withEditorExportSources: async (request: Omit<Run, 'ended' | 'folder'>, consume: Consume) => {
    const run: Run = { timeline: request.timeline, signal: request.signal, localMediaUris: request.localMediaUris, ended: false, folder: `file:///run${mockRuns.length}/` }; mockRuns.push(run);
    if (mockFails) { run.ended = true; return { ok: false, code: 'offline' }; }
    // As the real one: a file already on the phone is used where it is, the rest is put in this run's own folder.
    await consume(Object.fromEntries(request.timeline.video.map(({ mediaId }) => [mediaId!, request.localMediaUris[mediaId!] ?? `${run.folder}${mediaId}.mp4`]))); run.ended = true;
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
        expect(seen).toEqual({ ...local, m: 'file:///run0/m.mp4' });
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
    test('a file in use is never one that has been deleted, however many clips are looked at', async () => {
        const names = ['a', 'b', 'c', 'd', 'e', 'f'], base = timeline(turned);
        const many = { ...base, media: Object.fromEntries(names.map(id => [id, { ...base.media.m, id }])),
            // Two clips share the screen at the join, so its fetch covers one that was fetched before.
            video: names.map((id, k) => ({ ...clip, ...turned, id: `v-${id}`, mediaId: id, start: k * 90, ...(k === 1 ? { transition: 30, transitionType: 'dissolve' } : {}) })) } as Timeline;
        for (const frame of [10, 100, 200, 290, 380, 470, 100]) {
            await render(many, frame); await wait(600);
            const dead = mockRuns.filter(run => run.ended).map(run => run.folder);
            expect(Object.values(seen).filter(uri => dead.some(folder => uri.startsWith(folder)))).toEqual([]);
            expect(needsStillFiles(many, frame, seen)).toEqual([]);
        }
    });
    test('after a failed fetch the next pause tries again', async () => {
        mockFails = true; await render(timeline(turned), 10); await wait(600); expect(mockRuns).toHaveLength(1);
        mockFails = false; await render(timeline(turned), 20, false); await render(timeline(turned), 30); await wait(600);
        expect(mockRuns).toHaveLength(2); expect(seen.m).toBe('file:///run1/m.mp4');
    });
    test('a failed fetch leaves the moving preview in place and is not repeated for every frame', async () => {
        mockFails = true; await render(timeline(turned), 10); await wait(600); await render(timeline(turned), 11); await wait(600);
        expect(mockRuns).toHaveLength(1); expect(seen).toBe(local);
    });
});
