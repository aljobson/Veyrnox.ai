import { sourceFrame } from '../../../../app/veyrnox/_lib/editorSpeed.mjs';
import { end } from './editorUnseen';
import type { Clip, TextClip } from './nativeEditorModel';

/** Where the film's frames go: one that something begins in, and one that something ends at. Where a clip ends the next one begins, so there the two can differ. */
export type FilmTime = { readonly from: (frame: number) => number; readonly to: (frame: number) => number };
/** Far less than a frame. */
const ROUNDING = 1e-6;

/** The frame of the film in which a clip, now at another speed, shows what it showed in this one. The last one where it is too fast to show that. */
export function sameMoment(was: Clip, now: Clip, frame: number): number {
    const way = now.reverse ? -1 : 1, shown = way * sourceFrame(was, frame - was.start) - ROUNDING;
    let first = 0, last = now.len - 1;
    while (first < last) {
        const middle = Math.floor((first + last) / 2);
        if (way * sourceFrame(now, middle) < shown) first = middle + 1; else last = middle;
    }
    return now.start + first;
}

/** What lies over a film, at its new time, with the words and the movement in it. */
export function retimed<T extends Clip | TextClip>(item: T, { from, to }: FilmTime): T {
    const start = from(item.start), len = Math.max(1, to(end(item)) - start), { words, animation } = item;
    const within = (side: (frame: number) => number, frame: number) => side(item.start + frame) - start;
    // In a clip that got faster several may come to the same frame, and each needs one of its own.
    const spoken = words?.reduce<typeof words>((done, word) => {
        const last = done[done.length - 1], begun = Math.max(within(from, word.start), last ? last.start + last.len : -Infinity);
        return [...done, { ...word, start: begun, len: Math.max(1, within(to, word.start + word.len) - begun) }];
    }, []);
    const points = (key: 'keyframes' | 'parameterKeyframes' | 'maskKeyframes') => item[key] && { [key]: item[key].reduce<NonNullable<T[typeof key]>[number][]>((done, point) =>
        [...done, { ...point, frame: Math.max(within(to, point.frame), (done[done.length - 1]?.frame ?? -Infinity) + 1) }], []) };
    return { ...item, start, len, ...(spoken && { words: spoken }), ...points('keyframes'), ...points('parameterKeyframes'), ...points('maskKeyframes'),
        ...(animation?.span && { animation: { ...animation, span: Math.max(1, animation.span + len - item.len) } }) };
}
