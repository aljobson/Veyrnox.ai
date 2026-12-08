import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({ getItem: (key: string) => mockStore.get(key) ?? null, setItem: (key: string, value: string) => mockStore.set(key, value) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'a', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/haptics', () => ({ playSuccess: jest.fn() }));

import { createReloadCoalescer, noteLibraryChanged, onLibraryChanged } from '../src/lib/libraryChanges';
import { celebrateOutput, resetCelebrations } from '../src/lib/celebrate';

test('Library listeners hear every change until they unsubscribe', () => {
    const heard = jest.fn();
    const off = onLibraryChanged(heard);
    noteLibraryChanged();
    noteLibraryChanged();
    expect(heard).toHaveBeenCalledTimes(2);
    off();
    noteLibraryChanged();
    expect(heard).toHaveBeenCalledTimes(2);
});

test('a listener that throws does not stop the others', () => {
    const second = jest.fn();
    const offFirst = onLibraryChanged(() => { throw new Error('boom'); });
    const offSecond = onLibraryChanged(second);
    noteLibraryChanged();
    expect(second).toHaveBeenCalledTimes(1);
    offFirst(); offSecond();
});

test('a finished creation tells the Library to reload without a pull to refresh', () => {
    resetCelebrations();
    const heard = jest.fn();
    const off = onLibraryChanged(heard);
    celebrateOutput('11111111-1111-4111-8111-111111111111', 'image/png', true);
    expect(heard).toHaveBeenCalled();
    off();
});

test('a change during a reload runs one follow-up after that reload settles', async () => {
    const releases: (() => void)[] = [];
    const load = jest.fn(() => new Promise<void>(resolve => releases.push(resolve)));
    const reload = createReloadCoalescer(load);
    const settled = reload();
    reload();
    expect(load).toHaveBeenCalledTimes(1);
    releases.shift()!();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    releases.shift()!();
    await settled;
});

test('several changes during one reload still run exactly one follow-up', async () => {
    const releases: (() => void)[] = [];
    const load = jest.fn(() => new Promise<void>(resolve => releases.push(resolve)));
    const reload = createReloadCoalescer(load);
    const settled = reload();
    reload(); reload(); reload();
    releases.shift()!();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    releases.shift()!();
    await settled;
    expect(load).toHaveBeenCalledTimes(2);
});

test('a reload queued after the first load resolves still starts before the coalescer settles', async () => {
    let release!: () => void;
    const first = new Promise<void>(resolve => { release = resolve; });
    const load = jest.fn().mockReturnValueOnce(first).mockResolvedValue(undefined);
    const reload = createReloadCoalescer(load);
    const settled = reload();
    void first.then(() => { void reload(); });
    release();
    await settled;
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
});

test('focus, pull-to-refresh and Library changes share one coalescer', () => {
    const source = readFileSync(resolve(__dirname, '../src/app/(app)/(tabs)/library.tsx'), 'utf8');
    expect(source).toMatch(/const reload = useMemo\(\(\) => createReloadCoalescer\(load\), \[load\]\)/);
    expect(source).toMatch(/try \{ await reload\(\); \} finally/);
    expect(source).toMatch(/onLibraryChanged\(\(\) => \{ void reload\(\); \}\)/);
    expect(source).toMatch(/setFocused\(true\);\s+void reload\(\);/);
});
