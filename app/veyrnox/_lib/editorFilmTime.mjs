import { end } from './editorSpans.mjs';
import { ROUNDING, sourceFrame } from './editorSpeed.mjs';

/** The frame of the film in which a clip, now at another speed, shows what it showed in this one. The last one where it is too fast to show that. */
export function sameMoment(was, now, frame) {
    const way = now.reverse ? -1 : 1, shown = way * sourceFrame(was, frame - was.start) - ROUNDING;
    let first = 0, last = now.len - 1;
    while (first < last) {
        const middle = Math.floor((first + last) / 2);
        if (way * sourceFrame(now, middle) < shown) first = middle + 1; else last = middle;
    }
    return now.start + first;
}

export function retimed(item, { from, to }) {
    const start = from(item.start), len = Math.max(1, to(end(item)) - start), { words, animation } = item;
    const within = (side, frame) => side(item.start + frame) - start;
    const wordsApart = words?.reduce((done, word) => {
        const last = done[done.length - 1], begun = Math.max(within(from, word.start), last ? last.start + last.len : -Infinity);
        return [...done, { ...word, start: begun, len: Math.max(1, within(to, word.start + word.len) - begun) }];
    }, []);
    const pointsApart = key => item[key] && { [key]: item[key].reduce((done, point) =>
        [...done, { ...point, frame: Math.max(within(point.frame < item.len ? from : to, point.frame), (done[done.length - 1]?.frame ?? -Infinity) + 1) }], []) };
    return { ...item, start, len, ...(wordsApart && { words: wordsApart }), ...pointsApart('keyframes'), ...pointsApart('parameterKeyframes'), ...pointsApart('maskKeyframes'),
        ...(animation?.span && { animation: { ...animation, span: Math.max(1, animation.span + len - item.len) } }) };
}
