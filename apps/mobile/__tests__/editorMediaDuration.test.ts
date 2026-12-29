import { probeDuration } from '../src/lib/editorMediaDuration';
const mockListeners: Record<string, Function> = {};
const mockRelease = jest.fn();
const mockCreate = jest.fn(() => ({ status: 'loading', addListener: (name: string, fn: Function) => { mockListeners[name] = fn; return { remove: jest.fn() }; }, release: mockRelease }));
jest.mock('expo-video', () => ({ createVideoPlayer: (...args: unknown[]) => mockCreate(...args as []) }));
beforeEach(() => { jest.useFakeTimers(); jest.clearAllMocks(); });
afterEach(() => jest.useRealTimers());
test.each([4, 20, 0, NaN, Infinity, -1])('sourceLoad %s is verified or rejected and released', async seconds => {
    const result = probeDuration('file://device'); mockListeners.sourceLoad({ duration: seconds });
    expect(await result).toBe(Number.isFinite(seconds) && seconds > 0 ? seconds : null); expect(mockRelease).toHaveBeenCalledTimes(1);
});
test('timeout and native errors release the player', async () => {
    const timeout = probeDuration('file://device', 30); jest.advanceTimersByTime(30); expect(await timeout).toBeNull();
    const error = probeDuration('file://device'); mockListeners.statusChange({ status: 'error' }); expect(await error).toBeNull();
    expect(mockRelease).toHaveBeenCalledTimes(2);
});
test('a slow download is still measured after the limit for a file on the phone', async () => {
    const result = probeDuration('https://example.com/sound.wav'); jest.advanceTimersByTime(19_999);
    mockListeners.sourceLoad({ duration: 8 });
    expect(await result).toBe(8); expect(mockRelease).toHaveBeenCalledTimes(1);
});
test.each([['a download', 'https://example.com/sound.wav', 20_000], ['a download with a capital scheme', 'HTTPS://example.com/sound.wav', 20_000], ['a file on the phone', 'file://device', 8_000]])('%s that never loads is given up at its limit', async (_name, uri, limit) => {
    const settled = jest.fn(); void probeDuration(uri).then(settled);
    await jest.advanceTimersByTimeAsync(limit - 1); expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1); expect(settled).toHaveBeenCalledWith(null); expect(mockRelease).toHaveBeenCalledTimes(1);
});
