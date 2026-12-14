import { act } from 'react';
import { createRoot } from 'test-renderer';
import { EditorMediaPreview } from '../src/components/editor/EditorMediaPreview';
import { createFrameStore } from '../src/components/editor/editorFrameStore';

type Dimensions = { key: string; width: number; height: number };
const mockUpdates: ((previous: Dimensions) => Dimensions)[] = [];
// Hold only the dimension update. React may run it again after the decode effect returns.
jest.mock('react', () => {
    const react = jest.requireActual('react');
    return { ...react, useState(initial: unknown) {
        const state = react.useState(initial);
        return initial && typeof initial === 'object' && 'key' in initial && 'width' in initial && 'height' in initial
            ? [state[0], (update: (previous: Dimensions) => Dimensions) => mockUpdates.push(update)] : state;
    } };
});
const mockDecode = jest.fn();
const mockPlayer = { status: 'readyToPlay', currentTime: 0, pause: jest.fn(), generateThumbnailsAsync: mockDecode,
    addListener: jest.fn(() => ({ remove: jest.fn() })) };
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer, VideoView: () => null }));
let mockLoad: (event: { source: { width: number; height: number } }) => void;
jest.mock('expo-image', () => ({ Image: ({ onLoad }: { onLoad: typeof mockLoad }) => { mockLoad = onLoad; return null; } }));
jest.mock('../src/components/editor/EditorTransformLayer', () => ({
    EditorTransformLayer: ({ children }: { children: React.ReactNode }) => children,
}));

function thumbnail(width = 108, height = 192) {
    const release = jest.fn();
    const read = jest.fn((value: number) => {
        if (release.mock.calls.length) throw new Error('Dimension read after release');
        return value;
    });
    return { get width() { return read(width); }, get height() { return read(height); }, release, read };
}
const empty = { key: '', width: 0, height: 0 };
function preview(id = 'a', kind: 'video' | 'image' = 'video') {
    return <EditorMediaPreview api={{ request: jest.fn() }} localUri={'file:///' + id} media={{ id, kind }}
        clip={{ id, start: 0, len: 30 }} frameStore={createFrameStore()} fps={30} playing={false} />;
}
let root: ReturnType<typeof createRoot>;
beforeEach(() => { mockUpdates.length = 0; mockDecode.mockReset(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('decoded orientation survives deferred and repeated dimension updates after release', async () => {
    const first = thumbnail(), extra = thumbnail(192, 108);
    mockDecode.mockResolvedValue([first, extra]);
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    for (const item of [first, extra]) expect(item.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(1);
    const next = mockUpdates[0](empty);
    expect(next).toEqual({ key: 'a:video:::file:///a', width: 108, height: 192 });
    expect(mockUpdates[0](next)).toBe(next);
    expect(first.read).toHaveBeenCalledTimes(2);
    expect(extra.read).not.toHaveBeenCalled();
});

test.each(['switch', 'unmount'])('late thumbnails are released without dispatch after %s', async action => {
    const late = thumbnail();
    let done!: (items: typeof late[]) => void;
    mockDecode.mockReturnValueOnce(new Promise(resolve => { done = resolve; })).mockResolvedValue([]);
    await act(async () => root.render(preview()));
    await act(async () => root.render(action === 'switch' ? preview('b') : <></>));
    await act(async () => done([late]));
    expect(late.release).toHaveBeenCalledTimes(1);
    expect(late.read).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
});

test.each([[Infinity, 10], [10, Infinity], [0, 10], [10, -1], [NaN, 10]])('ignores invalid size %p by %p', async (w, h) => {
    const invalid = thumbnail(w, h);
    mockDecode.mockResolvedValue([invalid]);
    await act(async () => root.render(preview()));
    expect(invalid.release).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test.each(['empty', 'rejected'])('keeps native fit on %s decode', async mode => {
    if (mode === 'empty') mockDecode.mockResolvedValue([]);
    else mockDecode.mockRejectedValue(new Error('Unavailable'));
    await act(async () => root.render(preview()));
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(mockUpdates).toHaveLength(0);
});

test('still images keep their loaded size', async () => {
    await act(async () => root.render(preview('still', 'image')));
    const source = { width: 120, height: 80 };
    mockLoad({ source });
    source.width = 0;
    expect(mockUpdates[0](empty)).toEqual({ key: 'still:image:::file:///still', width: 120, height: 80 });
    expect(mockDecode).not.toHaveBeenCalled();
});
