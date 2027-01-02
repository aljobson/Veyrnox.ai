import { distributeWords } from '../../../../app/veyrnox/_lib/editorWords.mjs';
import { validateSequence } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { captionRefusal } from './editorCaptionErrors';
import type { CaptionResult } from './editorCaptionEdit';
import type { TextClip, Timeline } from './nativeEditorModel';

export type CaptionCase = 'upper' | 'lower' | 'title';
export const CAPTION_WORDS_MIN = 1, CAPTION_WORDS_MAX = 8;
/** Captions further apart than this are separate thoughts: regrouping never joins words across the pause. */
const REGROUP_GAP_SECONDS = 0.6;
type Word = NonNullable<TextClip['words']>[number];

const invalid: CaptionResult = { refused: { key: 'editorEditGate.invalid' } };
const captions = (tl: Timeline, trackId?: string) => tl.text.filter(c => c.caption && c.trackId === trackId).sort((a, b) => a.start - b.start);
const locked = (tl: Timeline, clips: readonly TextClip[]) => tl.tracks.some(track => track.locked && clips.some(c => c.trackId === track.id));
const wordsOf = (cue: TextClip) => cue.words;

function commit(tl: Timeline, touched: readonly TextClip[], text: TextClip[], seq = tl.seq): CaptionResult {
    if (locked(tl, touched)) return { refused: { key: 'editorCaptionTools.locked' } };
    const next = { ...tl, text, seq }, problem = validateSequence(next) as string | null;
    return problem ? { refused: captionRefusal(problem) } : { timeline: next };
}

/** The caption before or after this one on its track, or undefined at either end. */
export function captionNeighbour(tl: Timeline, id: string, direction: 'up' | 'down'): TextClip | undefined {
    const cue = tl.text.find(c => c.id === id && c.caption);
    if (!cue) return undefined;
    const row = captions(tl, cue.trackId);
    return row[row.findIndex(c => c.id === id) + (direction === 'up' ? -1 : 1)];
}

export function captionMerge(tl: Timeline, id: string, direction: 'up' | 'down'): CaptionResult {
    const cue = tl.text.find(c => c.id === id), other = captionNeighbour(tl, id, direction);
    if (!cue || !other) return invalid;
    const [first, second] = direction === 'up' ? [other, cue] : [cue, other];
    const a = spokenWords(first), b = spokenWords(second), shift = second.start - first.start;
    const merged = {
        ...first, len: Math.max(first.start + first.len, second.start + second.len) - first.start, text: `${spokenText(first, a)} ${spokenText(second, b)}`,
        words: a.length && b.length ? [...a, ...b.map(word => ({ ...word, start: word.start + shift }))] : [],
        wordsEstimated: !!first.wordsEstimated || !!second.wordsEstimated,
    } as TextClip;
    return commit(tl, [first, second], tl.text.flatMap(c => c.id === first.id ? [merged] : c.id === second.id ? [] : [c]));
}

/** A caption cut or trimmed on the timeline still carries every word it had. Only those spoken inside it belong to it. */
export function spokenWords(cue: TextClip): Word[] {
    return (wordsOf(cue) ?? []).flatMap(word => {
        const middle = word.start + word.len / 2;
        if (middle < 0 || middle >= cue.len) return [];
        const start = Math.max(0, word.start);
        return [{ ...word, start, len: Math.max(1, Math.min(cue.len, word.start + word.len) - start) }];
    });
}
const spokenText = (cue: TextClip, words: readonly Word[]) => words.length && words.length < (wordsOf(cue)?.length ?? 0)
    ? words.map(word => word.text.trim()).join(' ') : cue.text.trim();
function timedWords(cue: TextClip): Word[] | null {
    const words = spokenWords(cue);
    if (words.length) return words;
    const spread = distributeWords(cue) as { words: Word[] } | { error: string };
    return 'error' in spread ? null : spread.words;
}

const cueFrom = (source: TextClip, id: string, words: readonly Word[], start: number, end: number, estimated: boolean) => ({
    ...source, id, start, len: end - start, text: words.map(word => word.text.trim()).join(' '),
    words: words.map(word => ({ ...word, start: word.start - start })), wordsEstimated: estimated,
}) as TextClip;

/** A caption needs two words before it can be split. */
export const captionCanSplit = (cue: TextClip) => (timedWords(cue)?.length ?? 0) > 1;

/** Splits at the word under the playhead, or at the middle word when the playhead is outside the caption. */
export function captionSplit(tl: Timeline, id: string, frame: number): CaptionResult {
    const cue = tl.text.find(c => c.id === id && c.caption), words = cue && timedWords(cue);
    if (!cue || !words || words.length < 2) return invalid;
    const offset = frame - cue.start, inside = offset > 0 && offset < cue.len;
    const wanted = inside ? words.findIndex(word => word.start >= offset) : Math.ceil(words.length / 2);
    const at = Math.max(1, wanted < 0 ? words.length - 1 : wanted);
    const placed = words.map(word => ({ ...word, start: word.start + cue.start })), cut = placed[at].start;
    const estimated = !wordsOf(cue)?.length || !!cue.wordsEstimated;
    const seq = tl.seq + 1;
    const parts = [cueFrom(cue, cue.id, placed.slice(0, at), cue.start, cut, estimated), cueFrom(cue, `t${seq}`, placed.slice(at), cut, cue.start + cue.len, estimated)];
    return commit(tl, [cue], tl.text.flatMap(c => c.id === cue.id ? parts : [c]), seq);
}

function recase(text: string, mode: CaptionCase) {
    if (mode === 'upper') return text.toLocaleUpperCase();
    const lower = text.toLocaleLowerCase();
    return mode === 'lower' ? lower : lower.replace(/(^|\s)(\p{L})/gu, (_, gap: string, letter: string) => gap + letter.toLocaleUpperCase());
}
// Sentence marks only: an apostrophe or hyphen inside a word, and a decimal point or comma inside a number, are part of it.
const unpunctuate = (text: string) => text.replace(/(?!(?<=\d)[.,:](?=\d))[.,!?;:…。、，！？；："“”«»¿¡]/gu, '').replace(/\s+/g, ' ').trim();

function rewrite(tl: Timeline, change: (text: string) => string): CaptionResult {
    const cues = tl.text.filter(c => c.caption);
    if (!cues.length) return invalid;
    return commit(tl, cues, tl.text.map(cue => {
        if (!cue.caption) return cue;
        const text = change(cue.text), words = wordsOf(cue);
        if (!text) return cue;
        return { ...cue, text, ...(words ? { words: words.map(word => ({ ...word, text: change(word.text) })).filter(word => word.text) } : {}) } as TextClip;
    }));
}
export const captionsCase = (tl: Timeline, mode: CaptionCase) => rewrite(tl, text => recase(text, mode));
export const captionsWithoutPunctuation = (tl: Timeline) => rewrite(tl, unpunctuate);

/** Regroups every caption track into captions of at most `count` words, keeping each word's own time and each pause. */
export function captionsRegroup(tl: Timeline, count: number): CaptionResult {
    if (!Number.isInteger(count) || count < CAPTION_WORDS_MIN || count > CAPTION_WORDS_MAX) return invalid;
    const cues = tl.text.filter(c => c.caption);
    if (!cues.length) return invalid;
    const made: TextClip[] = [], gap = REGROUP_GAP_SECONDS * tl.fps;
    let seq = tl.seq;
    for (const trackId of new Set(cues.map(c => c.trackId))) {
        const runs: TextClip[][] = [];
        for (const cue of captions(tl, trackId)) {
            const last = runs.at(-1)?.at(-1);
            if (last && cue.start - (last.start + last.len) <= gap) runs.at(-1)!.push(cue); else runs.push([cue]);
        }
        for (const run of runs) {
            const words: (Word & { cue: TextClip })[] = [];
            for (const cue of run) {
                const timed = timedWords(cue);
                if (!timed) return { refused: { key: 'editorCaptionTools.distributeShort' } };
                words.push(...timed.map(word => ({ ...word, start: word.start + cue.start, cue })));
            }
            const end = Math.max(...run.map(c => c.start + c.len)), used = new Set<string>();
            for (let i = 0; i < words.length; i += count) {
                const chunk = words.slice(i, i + count), source = chunk[0].cue, id = used.has(source.id) ? `t${++seq}` : source.id;
                used.add(id);
                const start = i === 0 ? run[0].start : chunk[0].start;
                made.push(cueFrom(source, id, chunk.map(({ cue: _, ...word }) => word), start, words[i + count]?.start ?? end, chunk.some(w => !wordsOf(w.cue)?.length || !!w.cue.wordsEstimated)));
            }
        }
    }
    return commit(tl, cues, [...tl.text.filter(c => !c.caption), ...made], seq);
}
