import type { Clip, Timeline } from '../../../apps/mobile/src/lib/nativeEditorModel';

export type Span = { readonly start: number; readonly len: number };
/** Frames of the film, up to and not including `to`. */
export type Stretch = { readonly from: number; readonly to: number };
/** For each clip that is not seen for all of its time, when it is not. */
export type UnseenClips = Readonly<Record<string, readonly Stretch[]>>;
export function end(item: Span): number;
export function range(item: Span): Stretch;
export function overlap(a: Span, b: Span): boolean;
export function heldBy(timeline: Timeline, state: 'locked' | 'hidden'): (item: { readonly trackId?: string }) => boolean;
export function shownClips(timeline: Timeline): Clip[];
export function lastSeen(timeline: Timeline): number;
export function uncoveredStretches(stretches: readonly Stretch[], taken: readonly Stretch[]): Stretch[];
