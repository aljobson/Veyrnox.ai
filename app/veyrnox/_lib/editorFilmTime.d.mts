import type { Clip, TextClip } from '../../../apps/mobile/src/lib/nativeEditorModel';

/** Where the film's frames go: one that something begins in, and one that something ends at. Where a clip ends the next one begins, so there the two can differ. */
export type FilmTime = { readonly from: (frame: number) => number; readonly to: (frame: number) => number };
export function sameMoment(was: Clip, now: Clip, frame: number): number;
export function retimed<T extends Clip | TextClip>(item: T, time: FilmTime): T;
