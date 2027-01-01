const mockProbe = jest.fn();
jest.mock('../src/lib/editorVideoSize', () => ({ probeVideoSize: (...args: unknown[]) => mockProbe(...args) }));

import { Image } from 'react-native';
import { measureClip } from '../src/lib/editorClipSize';
import type { Media } from '../src/lib/nativeEditorModel';

const JOB = '11111111-1111-4111-8111-111111111111', HD = { width: 1280, height: 720 };
const media = (id: string, kind = 'video'): Media => ({ id, kind, frames: 90, width: 0, height: 0 });
const request = jest.fn(), api = { request } as never;
const getSize = jest.spyOn(Image, 'getSize');
beforeEach(() => { mockProbe.mockReset(); request.mockReset(); getSize.mockReset(); });

test('a video from Files is measured at its full size on the phone', async () => {
    mockProbe.mockResolvedValue(HD);
    expect(await measureClip(api, media('l-1'), 'file:///clip.mov')).toEqual(HD);
    expect(mockProbe.mock.calls[0][0]).toBe('file:///clip.mov');
    expect(mockProbe.mock.calls[0][2]).toBeGreaterThanOrEqual(3840); // the usual limit of 720 would make every clip look small
    expect(request).not.toHaveBeenCalled();
});

test('the server tells the size of a Library video, so nothing is downloaded', async () => {
    request.mockResolvedValue({ seconds: 8, ...HD });
    expect(await measureClip(api, media(`j-${JOB}`))).toEqual(HD);
    expect(request.mock.calls).toEqual([[`/api/v1/jobs/${JOB}/media-info`]]);
    expect(mockProbe).not.toHaveBeenCalled();
});

test('a photo is measured from its file, or from its Library link', async () => {
    getSize.mockImplementation(((_uri: string, done: (width: number, height: number) => void) => done(1024, 1024)) as never);
    expect(await measureClip(api, media('l-1', 'image'), 'file:///photo.jpg')).toEqual({ width: 1024, height: 1024 });
    request.mockResolvedValue({ url: 'https://files.example/photo.png', mime_type: 'image/png' });
    expect(await measureClip(api, media(`j-${JOB}`, 'image'))).toEqual({ width: 1024, height: 1024 });
    expect(getSize.mock.calls.map(call => call[0])).toEqual(['file:///photo.jpg', 'https://files.example/photo.png']);
});

test('a file that cannot be read, and sound, have no size', async () => {
    getSize.mockImplementation(((_uri: string, _done: unknown, failed: () => void) => failed()) as never);
    expect(await measureClip(api, media('l-1', 'image'), 'file:///gone.jpg')).toBeNull();
    expect(await measureClip(api, media('l-2', 'image'))).toBeNull();
    expect(await measureClip(api, media('l-3', 'audio'), 'file:///song.mp3')).toBeNull();
    expect(await measureClip(api, media('l-4'))).toBeNull();
});
