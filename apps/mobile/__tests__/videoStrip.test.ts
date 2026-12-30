import { clearStrips, nearestFrame, stripFrames, stripTimes, watchStrip } from '../src/lib/videoStrip';

let accountChanged = () => {};
jest.mock('../src/lib/appCache', () => ({ subscribeCacheUser: (listener: () => void) => { mockSubscribe(listener); return () => {}; } }));
const mockSubscribe = (listener: () => void) => { accountChanged = listener; };

const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
type Generate = jest.Mock<Promise<any[]>, [number[]]>;
const images: Generate = jest.fn(async (times: number[]) => times.map(at => ({ at })));
const player = (generate: Generate = images, duration = 20) => {
    const release = jest.fn();
    return { release, createPlayer: jest.fn(() => ({ status: 'readyToPlay', duration, addListener: () => ({ remove() {} }), generateThumbnailsAsync: generate, release })) as any };
};
beforeEach(() => { images.mockClear(); clearStrips(); });

test('the first pictures span the whole file, and every moment is read once', () => {
    const times = stripTimes(20);
    expect(times).toHaveLength(40); expect(new Set(times).size).toBe(40);
    expect(times.slice(0, 5)).toEqual([0, 4, 8, 12, 16]);
    expect(stripTimes(3600)).toHaveLength(96);
    expect(stripTimes(0)).toEqual([]);
});
test('pictures arrive in stages and the file is let go at the end', async () => {
    const deps = player(), seen: number[] = [];
    watchStrip('a', 'file:///a.mp4', () => seen.push(stripFrames('a').length), deps);
    await settle();
    expect(seen).toEqual([8, 16, 24, 32, 40]);
    expect(nearestFrame(stripFrames('a'), 7.9)?.seconds).toBe(8);
    expect(deps.release).toHaveBeenCalledTimes(1);
});
test('reading stops when nobody is looking, and carries on later without repeating itself', async () => {
    let stop = () => {};
    const first = player(), second = player();
    stop = watchStrip('b', 'file:///b.mp4', () => stop(), first);
    await settle();
    expect(stripFrames('b')).toHaveLength(8); expect(first.release).toHaveBeenCalled();
    watchStrip('b', 'file:///b.mp4', () => {}, second); await settle();
    expect(stripFrames('b')).toHaveLength(40);
    expect(new Set(images.mock.calls.flatMap(([times]) => times)).size).toBe(images.mock.calls.flatMap(([times]) => times).length);
});
test('one unreadable stretch leaves the other pictures in place', async () => {
    const patchy: Generate = jest.fn(async times => { if (times.includes(4)) throw new Error('bad'); return times.map(at => ({ at })); });
    watchStrip('c', 'file:///c.mp4', () => {}, player(patchy)); await settle();
    expect(stripFrames('c')).toHaveLength(32);
});
test('files are read one at a time, so the preview keeps its decoder', async () => {
    let finish = (_: any[]) => {};
    const slow = player(jest.fn(() => new Promise(resolve => { finish = resolve; })) as any, 0.5), next = player();
    watchStrip('d', 'file:///d.mp4', () => {}, slow); watchStrip('e', 'file:///e.mp4', () => {}, next);
    await settle(); expect(slow.createPlayer).toHaveBeenCalled(); expect(next.createPlayer).not.toHaveBeenCalled();
    finish([{}]); await settle(); expect(next.createPlayer).toHaveBeenCalled();
});
test('another account never sees the last one\'s pictures', async () => {
    watchStrip('f', 'file:///f.mp4', () => {}, player()); await settle();
    expect(stripFrames('f').length).toBeGreaterThan(0);
    accountChanged();
    expect(stripFrames('f')).toEqual([]);
});
test('a strip left half read is finished next time, even if its last turn came and went unread', async () => {
    let stop = () => {};
    stop = watchStrip('g', 'file:///g.mp4', () => stop(), player()); await settle();
    const unread = jest.fn(() => { throw new Error('offline'); });
    watchStrip('g', 'file:///g.mp4', () => {}, { createPlayer: unread as any })(); await settle();
    watchStrip('g', 'file:///g.mp4', () => {}, { createPlayer: unread as any })(); await settle();
    expect(stripFrames('g')).toHaveLength(8);
    watchStrip('g', 'file:///g.mp4', () => {}, player()); await settle();
    expect(stripFrames('g')).toHaveLength(40);
});
test('a fresher address that arrives while waiting is the one that is read', async () => {
    let finish = (_: any[]) => {};
    const slow = player(jest.fn(() => new Promise(resolve => { finish = resolve; })) as any, 0.5), next = player();
    watchStrip('h', 'file:///h.mp4', () => {}, slow);
    watchStrip('i', 'https://old', () => {}, next)(); watchStrip('i', 'file:///i.mp4', () => {}, next);
    await settle(); finish([{}]); await settle();
    expect(next.createPlayer.mock.calls).toEqual([['file:///i.mp4']]);
});
test('pictures that come back in another order still land on their own moments', async () => {
    const shuffled: Generate = jest.fn(async times => times.map(at => ({ at, requestedTime: at })).reverse());
    watchStrip('j', 'file:///j.mp4', () => {}, player(shuffled)); await settle();
    expect(stripFrames('j').every(frame => (frame.image as any).at === frame.seconds)).toBe(true);
});
