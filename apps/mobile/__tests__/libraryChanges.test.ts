const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({ getItem: (key: string) => mockStore.get(key) ?? null, setItem: (key: string, value: string) => mockStore.set(key, value) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'a', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/haptics', () => ({ playSuccess: jest.fn() }));

import { noteLibraryChanged, onLibraryChanged } from '../src/lib/libraryChanges';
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
