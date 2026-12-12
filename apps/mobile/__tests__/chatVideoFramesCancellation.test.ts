import { loadVideo, type FrameDeps } from '../src/lib/chatVideoFrames';

test('aborting video startup releases the player and removes its listeners immediately', async () => {
    jest.useFakeTimers();
    const remove = jest.fn();
    const release = jest.fn();
    const addListener = jest.fn(() => ({ remove }));
    const player = { status: 'loading', duration: 0, addListener, release };
    const deps: FrameDeps = { createPlayer: () => player as never, manipulate: jest.fn() as never };
    const abort = new AbortController();

    const pending = loadVideo('https://example.test/clip.mp4', deps, abort.signal);
    expect(addListener).toHaveBeenCalledTimes(2);
    abort.abort();

    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(release).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(2);
});

afterEach(() => jest.useRealTimers());
