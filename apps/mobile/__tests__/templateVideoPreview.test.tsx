import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { TemplateVideoPreview } from '../src/components/templates/TemplateVideoPreview';
import { STALL_MS } from '../src/lib/previewQueue';

const mockSources: { uri: string; useCaching?: boolean }[] = [];
const mockStatus = new Map<string, (event: { status: string }) => void>();
jest.mock('expo-video', () => ({
    VideoView: 'PreviewVideo',
    useVideoPlayer: (source: { uri: string }) => require('react').useMemo(() => {
        mockSources.push(source);
        return {
            play: jest.fn(), pause: jest.fn(),
            addListener: (_name: string, listener: (event: { status: string }) => void) => { mockStatus.set(source.uri, listener); return { remove: jest.fn() }; },
        };
    }, [source.uri]),
}));

let root: Root;
const started = () => mockSources.map((source) => source.uri);
const show = (...urls: string[]) => act(async () => root.render(<>{urls.map((url) => <TemplateVideoPreview key={url} url={url} onFail={jest.fn()} />)}</>));

beforeEach(() => { jest.useFakeTimers(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockSources.length = 0; mockStatus.clear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('a preview is kept on the phone, so watching it again downloads nothing', async () => {
    await show('a');
    expect(mockSources[0]).toEqual({ uri: 'a', useCaching: true });
});

test('two previews load at a time and the next starts when one is ready', async () => {
    await show('a', 'b', 'c');
    expect(started()).toEqual(['a', 'b']);
    await act(async () => mockStatus.get('a')?.({ status: 'readyToPlay' }));
    expect(started()).toEqual(['a', 'b', 'c']);
});

test('a preview that stalls does not hold up the others', async () => {
    await show('a', 'b', 'c');
    await act(async () => { jest.advanceTimersByTime(STALL_MS); });
    expect(started()).toEqual(['a', 'b', 'c']);
});

test('scrolling a loading preview away lets the next one start', async () => {
    await show('a', 'b', 'c');
    await show('b', 'c');
    expect(started()).toEqual(['a', 'b', 'c']);
});

test('a clip the cached loader gives up on is streamed once more before the tile fails', async () => {
    const onFail = jest.fn();
    await act(async () => root.render(<TemplateVideoPreview url="a" onFail={onFail} />));
    await act(async () => mockStatus.get('a')?.({ status: 'error' }));
    expect(mockSources).toEqual([{ uri: 'a', useCaching: true }, { uri: 'a', useCaching: false }]);
    expect(onFail).not.toHaveBeenCalled();
    await act(async () => mockStatus.get('a')?.({ status: 'error' }));
    expect(onFail).toHaveBeenCalledTimes(1);
});
