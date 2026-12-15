import { clean } from './editorAgentOperations';
import type { TextClip } from './nativeEditorModel';
import type { BestCutInput, BestCutPlan } from './bestCutPlan';
/** Keep provider words intact (including Arabic shaping and CJK grapheme clusters). */
export function bestCutCaptions(plan: BestCutPlan, inputs: BestCutInput[], trackId: string, seq: number, available = 150): { items: TextClip[]; seq: number; omitted: boolean } {
    const words: { text: string; start: number; end: number; range: number }[] = [];
    let omitted = false;
    plan.ranges.forEach((range, index) => {
        const analysis = inputs.find(c => c.mediaId === range.mediaId)?.analysis;
        if (!analysis || analysis.language === 'und') { omitted = true; return; }
        for (const word of analysis.chunks) {
            const from = Math.floor(word.start * plan.fps + 1e-7), to = Math.ceil(word.end * plan.fps - 1e-7);
            // A partially cut word is not captioned as though it were spoken in full.
            if (from < range.from || to > range.to) continue;
            if (to <= from) { omitted = true; continue; }
            if (word.text.length > 200) { omitted = true; continue; }
            const start = range.start + from - range.from, end = range.start + to - range.from;
            const previous = words.at(-1);
            if (previous && previous.range === index) {
                if (start < previous.start) { omitted = true; continue; }
                if (start === previous.start) {
                    const joined = previous.text + ' ' + clean(word.text);
                    if (joined.length > 200) { omitted = true; continue; }
                    previous.text = joined;
                    previous.end = Math.max(previous.end, end);
                    continue;
                }
                previous.end = Math.min(previous.end, start);
            }
            words.push({ text: clean(word.text), start, end, range: index });
        }
    });
    for (let group = 1; group <= 3; group++) {
        const items: TextClip[] = []; let next = seq;
        for (let i = 0; i < words.length;) {
            const batch = [words[i++]];
            while (batch.length < group && i < words.length && words[i].range === batch[0].range && words[i].start === batch[batch.length - 1].end && (batch.map(w => w.text).join(' ') + ' ' + words[i].text).length <= 200) batch.push(words[i++]);
            const text = clean(batch.map(w => w.text).join(' ')); if (!text) continue;
            items.push({ id: `t${++next}`, text, start: batch[0].start, len: Math.max(...batch.map(w => w.end)) - batch[0].start, trackId, x: .5, y: .85, size: 6 });
        }
        if (items.length <= available) return { items, seq: next, omitted };
    }
    return { items: [], seq, omitted: true };
}

// Keep every remaining cue intact, even when the shorter cut would change the grouping budget.
export function sameRetainedCaptions(both: TextClip[], shorter: TextClip[], offset: number) {
    if (!Number.isInteger(offset) || offset <= 0 || both.some(c => c.start < offset && c.start + c.len > offset)) return false;
    const retained = both.filter(c => c.start >= offset);
    return retained.length === shorter.length && retained.every((cue, i) => {
        const other = shorter[i];
        return cue.text === other.text && cue.start - offset === other.start && cue.len === other.len && cue.trackId === other.trackId;
    });
}
