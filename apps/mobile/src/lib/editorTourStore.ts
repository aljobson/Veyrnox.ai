import { appStorage } from './appCache';

// Remembers that the simple editor tour was finished or skipped. Failures only mean the tour may show again.
export const EDITOR_TOUR_SLOT = 'editor.tour.v1';

export async function hasSeenEditorTour(): Promise<boolean> {
    try { return (await appStorage.get(EDITOR_TOUR_SLOT)) === 'seen'; } catch { return false; }
}

export async function markEditorTourSeen(): Promise<void> {
    await appStorage.set(EDITOR_TOUR_SLOT, 'seen').catch(() => undefined);
}
