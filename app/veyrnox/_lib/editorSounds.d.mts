import type { Clip, Timeline } from '../../../apps/mobile/src/lib/nativeEditorModel';

/** By clip: how loud it is along its length. */
export type Waveforms = Readonly<Record<string, readonly number[]>>;
export const MOMENT: number;
export function inStep(a: Clip, b: Clip): boolean;
export function stopsWithAnother(timeline: Timeline, sound: Clip): boolean;
export function runsPastFilm(timeline: Timeline, sound: Clip): boolean;
export function mayBeVoice(timeline: Timeline, sound: Clip): boolean;
export function cutToFit(timeline: Timeline, sound: Clip, others?: readonly Clip[]): boolean;
export function isEffect(timeline: Timeline, sound: Clip): boolean;
export function isSpoken(timeline: Timeline, sound: Clip): boolean;
export function heardClips(timeline: Timeline, waveforms: Waveforms): readonly Clip[];
export function speakingSounds(timeline: Timeline, waveforms: Waveforms): ReadonlySet<string>;
export function captionVoices(timeline: Timeline, waveforms: Waveforms): ReadonlyMap<string, Clip>;
