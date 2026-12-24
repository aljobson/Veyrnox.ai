const mockProbe = jest.fn();
jest.mock('../src/lib/editorVideoSize', () => ({ probeVideoSize: (...args: unknown[]) => mockProbe(...args) }));

import type { ApiClient } from '../src/lib/api';
import type { BestCutClip } from '../src/lib/bestCutFlow';
import { footageAspect } from '../src/lib/bestCutShape';

const request = jest.fn();
const api = { request } as unknown as ApiClient;
const clip = (id: string, extra: Partial<BestCutClip> = {}, width = 0, height = 0): BestCutClip =>
    ({ media: { id, kind: 'video', frames: 300, width, height }, duration: 10, ...extra });
const file = { file: 'file:///clip.mov' } as BestCutClip['file'];
const shape = (clips: BestCutClip[], signal = new AbortController().signal) => footageAspect(api, clips, signal);
beforeEach(() => { jest.resetAllMocks(); });

test('a clip from Files is measured on the phone', async () => {
    mockProbe.mockResolvedValue({ width: 405, height: 720 });
    await expect(shape([clip('l-1', { file })])).resolves.toBe('9:16');
    expect(mockProbe).toHaveBeenCalledWith('file:///clip.mov');
});

test('a library clip already in the edit is measured by the server', async () => {
    request.mockResolvedValue({ seconds: 10, width: 720, height: 1280 });
    await expect(shape([clip('j-1', { source: { type: 'job', jobId: '1' } })])).resolves.toBe('9:16');
});

test('a known size needs no lookup, and an unreadable clip leaves the choice to the next one', async () => {
    mockProbe.mockResolvedValue(null);
    await expect(shape([clip('l-1', { file }), clip('l-2', {}, 1080, 1080)])).resolves.toBe('1:1');
    expect(request).not.toHaveBeenCalled();
    await expect(shape([clip('l-1', { file })])).resolves.toBeNull();
});

test('Cancel ends the wait at once and measures no further clip', async () => {
    const controller = new AbortController();
    mockProbe.mockImplementation(() => new Promise(() => {}));
    const answer = shape([clip('l-1', { file }), clip('l-2', { file })], controller.signal);
    controller.abort();
    await expect(answer).resolves.toBeNull();
    expect(mockProbe).toHaveBeenCalledTimes(1);
});

test('several unreadable clips share one time limit', async () => {
    jest.useFakeTimers();
    try {
        mockProbe.mockImplementation(() => new Promise(() => {}));
        const answer = shape([clip('l-1', { file }), clip('l-2', { file }), clip('l-3', { file })]);
        await jest.advanceTimersByTimeAsync(8000);
        await expect(answer).resolves.toBeNull();
        expect(mockProbe).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
});
