import type { Closing } from './editorCloseGap';
import type { Timeline } from './nativeEditorModel';
import { coverAfter } from './projectCover';

/** The film once a clip plays at another speed. */
export function speedFilm(_timeline: Timeline, changed: Timeline, _id: string, _closing: Closing): Timeline {
    return changed;
}

/** The cover once a clip plays at another speed. */
export const coverAfterSpeed = <T extends { readonly frame: number }>(cover: T, before: Timeline, after: Timeline, _id: string): T => coverAfter(cover, before, after);
