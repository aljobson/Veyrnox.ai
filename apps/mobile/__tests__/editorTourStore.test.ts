const mockStore = new Map<string, string>();
const mockRead = jest.fn(async (key: string) => mockStore.get(key) ?? null);
jest.mock('../src/lib/appCache', () => ({
    appStorage: {
        get: (key: string) => mockRead(key),
        set: async (key: string, value: string) => void mockStore.set(key, value),
        remove: async (key: string) => void mockStore.delete(key),
    },
}));

import { EDITOR_TOUR_SLOT, hasSeenEditorTour, markEditorTourSeen } from '../src/lib/editorTourStore';

describe('editor tour store', () => {
    beforeEach(() => { mockStore.clear(); mockRead.mockClear(); mockRead.mockImplementation(async (key: string) => mockStore.get(key) ?? null); });

    it('reports unseen until marked, then seen', async () => {
        expect(await hasSeenEditorTour()).toBe(false);
        await markEditorTourSeen();
        expect(mockStore.get(EDITOR_TOUR_SLOT)).toBe('seen');
        expect(await hasSeenEditorTour()).toBe(true);
    });

    it('treats a failed read as unseen so the tour can show again', async () => {
        mockStore.set(EDITOR_TOUR_SLOT, 'seen');
        mockRead.mockRejectedValueOnce(new Error('storage unavailable'));
        expect(await hasSeenEditorTour()).toBe(false);
    });
});
