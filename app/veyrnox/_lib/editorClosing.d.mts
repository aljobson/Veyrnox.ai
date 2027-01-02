import type { Clip, TextClip, Timeline } from '../../../apps/mobile/src/lib/nativeEditorModel';
import type { Waveforms } from './editorSounds.mjs';
import type { Span, Stretch, UnseenClips } from './editorSpans.mjs';

export type Sounds = { /** By sound that has to keep its time: from how many frames on its end keeps a stretch open. */ readonly bound: ReadonlyMap<string, number>; /** Those that were cut to fit, and can be cut again. */ readonly music: ReadonlySet<string>;
    /** Those that belong to a cut or a moment, and may be heard or seen with anything. */ readonly effects: ReadonlySet<string>;
    /** Those that were never cut to fit, and may go on after the film for longer. */ readonly pastFilm: ReadonlySet<string> };
export type Closing = { readonly unseen: UnseenClips; readonly waveforms: Waveforms; /** Whether the project could be saved with this film. */ readonly accepts: (timeline: Timeline) => boolean };
export function shared(item: Span, stretch: Stretch): number;
export function total(stretches: readonly Stretch[]): number;
export function liesOn(item: Clip | TextClip, stretches: readonly Stretch[], part: number): boolean;
export function isStill(timeline: Timeline, clip: Clip): boolean;
export function soundsLeft(timeline: Timeline, left: Timeline, speaks: ReadonlySet<string>): Sounds;
export function closing(holes: readonly Stretch[]): { readonly at: (frame: number) => number; readonly lost: (item: Span) => number; readonly early: (item: Span) => number };
export function markersAt(timeline: Timeline, at: (frame: number) => number): Pick<Timeline, 'markers'> | undefined;
export function endMusic(before: Timeline, after: Timeline, music: ReadonlySet<string>): Timeline;
export function closeEmptied(timeline: Timeline, left: Timeline, sounds: Sounds, closing: Omit<Closing, 'waveforms'>, finished: (film: Timeline, stretches: readonly Stretch[]) => Timeline): { readonly stretches: readonly Stretch[]; readonly film: Timeline };
