import type { Timeline } from '../../../apps/mobile/src/lib/nativeEditorModel';
import type { Closing } from './editorClosing.mjs';

type Changed = Timeline | { error: string };
export type SpeedTry = { readonly id: string; readonly first: Timeline; readonly last: Changed };
export function speedFilm<T extends Changed>(timeline: Timeline, changed: T, id: string, closing?: Partial<Closing>): T;
export function speedTry(tried: SpeedTry | null, film: Timeline, id: string, edit: (film: Timeline) => Changed): SpeedTry;
