import { replaceSequenceClipMedia } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { clipAt, type Clip, type Media, type Selection, type Timeline } from './nativeEditorModel';

const MEDIA_MAX = 40;
export type ReplaceRefusal = 'gone' | 'locked' | 'kind' | 'full' | 'short';

/** Swaps the file behind a clip. Its place, length, look, motion and sound settings all stay. */
export function replaceClipMedia(timeline: Timeline, selection: Selection, media: Media): { timeline: Timeline } | { refused: ReplaceRefusal } {
    const clip = clipAt(timeline, selection) as Clip | undefined, current = clip?.mediaId ? timeline.media[clip.mediaId] : undefined;
    if (!clip || !current || selection.track === 'text') return { refused: 'gone' };
    if (timeline.tracks.some(track => track.id === clip.trackId && track.locked)) return { refused: 'locked' };
    if (current.kind !== media.kind || (selection.track === 'audio' && !media.hasAudio)) return { refused: 'kind' };
    if (!Object.hasOwn(timeline.media, media.id) && Object.keys(timeline.media).length >= MEDIA_MAX) return { refused: 'full' };
    const next = replaceSequenceClipMedia({ ...timeline, media: { ...timeline.media, [media.id]: media } }, selection.track, clip.id, media.id) as Timeline | { error: string };
    return 'error' in next ? { refused: 'short' } : { timeline: next };
}
