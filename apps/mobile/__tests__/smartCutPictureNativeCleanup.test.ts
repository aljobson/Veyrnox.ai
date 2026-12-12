import { ImageManipulator } from 'expo-image-manipulator';
import { Skia } from '@shopify/react-native-skia';
import { discardCacheCopy } from '../src/lib/cacheFiles';
import { readNativeThumbnail } from '../src/lib/smartCutPicture';

jest.mock('expo-image-manipulator', () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { PNG: 'png' } }));
jest.mock('@shopify/react-native-skia', () => ({
    Skia: {
        Data: { fromBase64: jest.fn(() => ({ dispose: jest.fn() })) },
        Image: { MakeImageFromEncoded: jest.fn(() => ({ width: () => 1, height: () => 1, readPixels: () => new Uint8Array([0, 0, 0, 255]), dispose: jest.fn() })) },
    },
    ColorType: { RGBA_8888: 'rgba' }, AlphaType: { Unpremul: 'unpremul' },
}));
jest.mock('../src/lib/cacheFiles', () => ({ discardCacheCopy: jest.fn() }));

afterEach(() => { jest.clearAllMocks(); jest.useRealTimers(); });

test('releases a render result that arrives after timeout', async () => {
    jest.useFakeTimers();
    let finish!: (value: any) => void;
    const contextRelease = jest.fn();
    const renderedRelease = jest.fn();
    jest.mocked(ImageManipulator.manipulate).mockReturnValue({
        renderAsync: () => new Promise(resolve => { finish = resolve; }),
        release: contextRelease,
    } as never);

    const pending = readNativeThumbnail({} as never, 0);
    const rejected = expect(pending).rejects.toThrow('picture_unreadable');
    await jest.advanceTimersByTimeAsync(15_000);
    await rejected;
    expect(contextRelease).toHaveBeenCalledTimes(1);
    finish({ release: renderedRelease });
    await Promise.resolve();
    expect(renderedRelease).toHaveBeenCalledTimes(1);
});

test('cleans a render result when the abort signal is already set', async () => {
    let finish!: (value: any) => void;
    const contextRelease = jest.fn();
    const renderedRelease = jest.fn();
    jest.mocked(ImageManipulator.manipulate).mockReturnValue({
        renderAsync: () => new Promise(resolve => { finish = resolve; }),
        release: contextRelease,
    } as never);
    const abort = new AbortController();
    abort.abort();

    await expect(readNativeThumbnail({} as never, 0, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(contextRelease).toHaveBeenCalledTimes(1);
    finish({ release: renderedRelease });
    await Promise.resolve();
    expect(renderedRelease).toHaveBeenCalledTimes(1);
});

test('aborting a pending render releases its context and the late image reference', async () => {
    let finish!: (value: any) => void;
    const contextRelease = jest.fn();
    const renderedRelease = jest.fn();
    jest.mocked(ImageManipulator.manipulate).mockReturnValue({
        renderAsync: () => new Promise(resolve => { finish = resolve; }),
        release: contextRelease,
    } as never);
    const abort = new AbortController();
    const pending = readNativeThumbnail({} as never, 0, abort.signal);
    abort.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(contextRelease).toHaveBeenCalledTimes(1);
    finish({ release: renderedRelease });
    await Promise.resolve();
    expect(renderedRelease).toHaveBeenCalledTimes(1);
});

test('aborting a pending save releases the image and discards its late cache file', async () => {
    let finish!: (value: any) => void;
    let markSaveStarted!: () => void;
    const saveStarted = new Promise<void>(resolve => { markSaveStarted = resolve; });
    const contextRelease = jest.fn();
    const renderedRelease = jest.fn();
    const lateUri = 'file:///cache/aborted-picture.png';
    jest.mocked(ImageManipulator.manipulate).mockReturnValue({
        renderAsync: async () => ({
            saveAsync: () => { markSaveStarted(); return new Promise(resolve => { finish = resolve; }); },
            release: renderedRelease,
        }),
        release: contextRelease,
    } as never);
    const abort = new AbortController();
    const pending = readNativeThumbnail({} as never, 0, abort.signal);
    await saveStarted;
    abort.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(contextRelease).toHaveBeenCalledTimes(1);
    expect(renderedRelease).toHaveBeenCalledTimes(1);
    finish({ uri: lateUri, base64: 'AAAA' });
    await Promise.resolve();
    expect(jest.mocked(discardCacheCopy).mock.calls.filter(([uri]) => uri === lateUri)).toHaveLength(1);
    expect(Skia.Data.fromBase64).not.toHaveBeenCalled();
});

test('releases a save operation on timeout and discards its late cache file', async () => {
    jest.useFakeTimers();
    let finish!: (value: any) => void;
    const contextRelease = jest.fn();
    const renderedRelease = jest.fn();
    const lateUri = 'file:///cache/late-picture.png';
    jest.mocked(ImageManipulator.manipulate).mockReturnValue({
        renderAsync: async () => ({
            saveAsync: () => new Promise(resolve => { finish = resolve; }),
            release: renderedRelease,
        }),
        release: contextRelease,
    } as never);

    const pending = readNativeThumbnail({} as never, 0);
    const rejected = expect(pending).rejects.toThrow('picture_unreadable');
    await jest.advanceTimersByTimeAsync(15_000);
    await rejected;
    expect(contextRelease).toHaveBeenCalledTimes(1);
    expect(renderedRelease).toHaveBeenCalledTimes(1);
    finish({ uri: lateUri, base64: 'AAAA' });
    await Promise.resolve();
    expect(discardCacheCopy).toHaveBeenCalledWith(lateUri);
    expect(jest.mocked(discardCacheCopy).mock.calls.filter(([uri]) => uri === lateUri)).toHaveLength(1);
    expect(Skia.Data.fromBase64).not.toHaveBeenCalled();
});
