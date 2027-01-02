import { validateSequence } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { speedRate, type SpeedResult } from '../../src/lib/editorSpeedEdit';
import { speedFilm } from '../../../../app/veyrnox/_lib/editorSpeedFilm.mjs';
import type { Selection, Timeline } from '../../src/lib/nativeEditorModel';
import { clip, filmOf, places, type Film, type Known } from './editorFilms';

/** Three clips of three seconds each. Unless a test says otherwise the middle one changes. */
export const THREE = [clip('v1', [0, 90]), clip('v2', [90, 90]), clip('v3', [180, 90])];
/** The same once the middle one plays twice as fast and half as fast, and the third moves with its end. */
export const JOINED = [{ v1: [0, 90], v2: [90, 45], v3: [135, 90] }, { v1: [0, 90], v2: [90, 180], v3: [270, 90] }];
export const project = (film: Film = {}) => filmOf({ video: THREE, ...film });
export type Edit = (timeline: Timeline, chosen: Selection) => SpeedResult;
export const rate = (times: number): Edit => (timeline, chosen) => speedRate(timeline, chosen, times);
export function clipAlone(timeline: Timeline, edit: Edit, id = 'v2'): Timeline {
    const result = edit(timeline, { track: 'video', id });
    if (!('timeline' in result)) throw new Error(result.refused);
    return result.timeline;
}
export function change(timeline: Timeline, edit: Edit, id = 'v2', { unseen = {}, waveforms = {} }: Known = {}): Timeline {
    const before = JSON.stringify(timeline);
    const next = speedFilm(timeline, clipAlone(timeline, edit, id), id, { unseen, waveforms, accepts: film => validateSequence(film) === null });
    expect(JSON.stringify(timeline)).toBe(before);
    expect(validateSequence(next)).toBeNull();
    return next;
}
export const twiceAndHalf = (film: Film, known?: Known, id = 'v2') => [2, .5].map(times => places(change(project(film), rate(times), id, known)));
export const faster = (film: Film, known?: Known, id?: string) => twiceAndHalf(film, known, id)[0], slower = (film: Film, known?: Known, id?: string) => twiceAndHalf(film, known, id)[1];
export const onlyTheClip = (film: Film, id = 'v2') => [2, .5].map(times => places(clipAlone(project(film), rate(times), id)));
