import { trackAudible } from '../../../../app/veyrnox/_lib/editorSelection.mjs';
import { dissolveTail, extractSequenceAudio } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { withTopTrack } from './editorInsertMedia';
import { lookRefusal } from './editorLookEdit';
import { clipAt, type Clip, type Selection, type Timeline } from './nativeEditorModel';

const MAX_AUDIO_CLIPS = 40;

export type SeparateAudioResult = { timeline: Timeline; selection: Selection } | { refused: 'locked' | 'full' | 'tooLarge' | 'invalid' };

/** A moving video clip whose own sound can be heard. At zero volume, or on a silenced track, there is nothing to move. */
export function canSeparateAudio(timeline: Timeline, selection: Selection | null): boolean {
    if (selection?.track !== 'video') return false;
    const clip = clipAt(timeline, selection) as Clip | undefined;
    return !!clip && !!timeline.media[clip.mediaId ?? '']?.hasAudio && clip.freezeFrame === undefined && (clip.volume ?? 1) > 0 && trackAudible(timeline, clip);
}

/** A new sound track right under the picture's, so it is in view. While some tracks are soloed it is soloed too, or the sound moved onto it would go silent. */
function withSoundTrackUnder(timeline: Timeline, pictureTrackId?: string): { timeline: Timeline; trackId: string } | null {
    const next = withTopTrack(timeline, 'audio');
    if (!next) return null;
    const soloed = timeline.tracks.some(track => track.solo && track.kind !== 'text'), created = next.tracks[next.tracks.length - 1];
    const track = soloed ? { ...created, solo: true } : created, others = next.tracks.slice(0, -1);
    const under = others.findIndex(other => other.id === pictureTrackId) + 1;
    return { timeline: { ...next, tracks: [...others.slice(0, under), track, ...others.slice(under)] }, trackId: track.id };
}

/** Moves a video clip's sound onto a sound track at the same time and silences the picture, so it still plays once. */
export function separateAudio(timeline: Timeline, selection: Selection): SeparateAudioResult {
    if (!canSeparateAudio(timeline, selection)) return { refused: 'invalid' };
    const clip = clipAt(timeline, selection) as Clip;
    if (timeline.tracks.some(track => track.id === clip.trackId && track.locked)) return { refused: 'locked' };
    if (timeline.audio.length >= MAX_AUDIO_CLIPS) return { refused: 'full' };
    // The sound can run on under a dissolve. Music that plays at the same time keeps its track, so the two never sit on top of each other.
    const end = clip.start + clip.len + dissolveTail(timeline, clip);
    const busy = (trackId: string) => timeline.audio.some(other => other.trackId === trackId && other.start < end && clip.start < other.start + other.len);
    const free = timeline.tracks.find(track => track.kind === 'audio' && !track.locked && trackAudible(timeline, { trackId: track.id }) && !busy(track.id));
    const target = free ? { timeline, trackId: free.id } : withSoundTrackUnder(timeline, clip.trackId);
    if (!target) return { refused: 'full' };
    const next = extractSequenceAudio(target.timeline, clip.id, target.trackId) as Timeline | { error: string };
    if ('error' in next) return { refused: lookRefusal(next.error) === 'tooLarge' ? 'tooLarge' : 'invalid' };
    return { timeline: next, selection: { track: 'audio', id: next.audio[next.audio.length - 1].id } };
}
