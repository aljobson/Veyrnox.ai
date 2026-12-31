import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';
import { useEditorTimelineWaveforms } from '../src/components/editor/useEditorTimelineWaveforms';

const mockDecode = jest.fn();
jest.mock('../src/lib/editorTimelineWaveform', () => ({ ...jest.requireActual('../src/lib/editorTimelineWaveform'), decodeTimelineWaveform: (...args: unknown[]) => mockDecode(...args) }));
jest.mock('../src/lib/editorMedia/turns', () => ({ readInBackground: (read: (signal: AbortSignal) => unknown, signal: AbortSignal) => Promise.resolve(read(signal)) }));

const uris = { film: 'file:///film.mp4' };
const film = (len: number): Timeline => ({ ...emptyTimeline(), seq: 1, media: { film: { id: 'film', kind: 'video', name: 'Film', frames: 300, hasAudio: true } },
    video: [{ id: 'v1', mediaId: 'film', trackId: 'video-0', start: 0, in: 0, len, volume: 1, transition: 0, rate: 1 }] });
let root: Root, seen: Record<string, number[]>;
function Probe({ timeline, replaced }: { timeline: Timeline; replaced?: number }) {
    seen = useEditorTimelineWaveforms('project-1', timeline, uris, 0, replaced ? { film: replaced } : undefined); return null;
}
const show = (timeline: Timeline, replaced?: number) => act(async () => { root.render(<Probe timeline={timeline} replaced={replaced} />); });
beforeEach(() => { mockDecode.mockReset(); root = createRoot(); });
afterEach(() => act(async () => root.unmount()));

test('a video known to have no sound stays without a sound row when it is trimmed, and is not read again', async () => {
    mockDecode.mockResolvedValue(null);
    await show(film(100)); expect(seen).toEqual({ v1: [] });
    const reads = mockDecode.mock.calls.length;
    await show(film(60)); expect(seen).toEqual({ v1: [] }); expect(mockDecode).toHaveBeenCalledTimes(reads);
});
test('a replaced file is read again', async () => {
    mockDecode.mockResolvedValueOnce(null).mockResolvedValue([.5, 1]);
    await show(film(100)); await show(film(100), 1); expect(seen).toEqual({ v1: [.5, 1] });
});
test('a sound that could not be read is not taken for silence', async () => {
    mockDecode.mockResolvedValue([]); await show(film(100)); expect(seen).toEqual({});
});
