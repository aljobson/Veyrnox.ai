// Mirror of web app/veyrnox/_components/music/musicWriting.js and musicLyricHandoff.js (selection parts).
// Client only: no network, no credits. __tests__/musicWritingParity.test.ts keeps it byte-identical to web.
export const MUSIC_REPLACEMENT_START = 'BEGIN REPLACEMENT LINES';
export const MUSIC_REPLACEMENT_END = 'END REPLACEMENT LINES';
export const MUSIC_LYRIC_ASSISTANT_REQUEST_MAX = 280;
export const MUSIC_LYRIC_ASSISTANT_PROMPT_MAX = 4000;
const MAX_LYRICS = 3000;

export const MUSIC_STYLE_DETAILS = Object.freeze([
    'wide stereo space with a close, intimate centre',
    'a restrained opening that grows into a clear final lift',
    'organic transients, gentle saturation and an uncluttered low end',
    'short room ambience with one memorable instrumental motif',
]);

export const MUSIC_PROMPT_SUGGESTIONS = Object.freeze([
    'A patient instrumental sunrise with felt piano, soft tape hiss and restrained drums',
    'A restless night-train rhythm with muted bass, brushed percussion and distant brass',
    'A bright coastal pulse with hand percussion, clean guitar and weightless synth layers',
    'A slow cinematic build from sparse strings into warm drums and a hopeful final lift',
]);

/** "Surprise me": the idea after the one in the box, or the first. A fixed local list: no network, no credits. */
export function nextMusicPrompt(current = ''): string {
    const index = MUSIC_PROMPT_SUGGESTIONS.indexOf(String(current).trim());
    return MUSIC_PROMPT_SUGGESTIONS[(index + 1) % MUSIC_PROMPT_SUGGESTIONS.length];
}

const RHYME_FAMILIES: readonly (readonly string[])[] = Object.freeze([
    Object.freeze(['light', 'night', 'sight', 'height', 'bright']),
    Object.freeze(['sea', 'free', 'key', 'me', 'memory']),
    Object.freeze(['time', 'rhyme', 'climb', 'chime']),
    Object.freeze(['heart', 'start', 'art', 'apart']),
    Object.freeze(['home', 'roam', 'chrome', 'known']),
    Object.freeze(['fire', 'higher', 'choir', 'wire']),
    Object.freeze(['blue', 'through', 'new', 'view']),
]);

export function augmentMusicStyle(value: string, maxLength = 500): string {
    const current = String(value || '').trim();
    const detail = MUSIC_STYLE_DETAILS.find(item => !current.toLowerCase().includes(item.toLowerCase()));
    if (!detail) return current;
    const next = current ? `${current}; ${detail}` : detail;
    return next.length <= maxLength ? next : current;
}

export type MusicWritingReferences = { readonly anchor: string; readonly rhymes: readonly string[]; readonly lineStarters: readonly string[] };

export function musicWritingReferences(value: string, selectionStart?: number, selectionEnd?: number): MusicWritingReferences {
    const text = String(value || '');
    const start = Math.max(0, Math.min(text.length, Number(selectionStart) || 0));
    const end = Math.max(start, Math.min(text.length, Number(selectionEnd) || start));
    const selected = text.slice(start, end).trim();
    const context = selected || text.slice(0, start);
    const words = context.toLowerCase().match(/[\p{L}\p{N}'-]+/gu) || [];
    const anchor = words.at(-1)?.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') || '';
    if (!anchor) return { anchor: '', rhymes: [], lineStarters: [] };
    const lookupAnchor = anchor.endsWith('s') ? anchor.slice(0, -1) : anchor;
    const family = RHYME_FAMILIES.find(items => items.includes(lookupAnchor)) || [];
    const rhymes = family.filter(item => item !== lookupAnchor).slice(0, 4);
    return {
        anchor,
        rhymes,
        lineStarters: [
            `Show “${anchor}” through a concrete image instead of naming the feeling.`,
            `Repeat “${anchor}” with one changed detail to create a hook.`,
            'Answer the line with a contrasting place, time, or point of view.',
        ],
    };
}

export function buildMusicLyricSelectionPrompt({ lyrics = '', selectionStart, selectionEnd, request = '' }: {
    lyrics?: string; selectionStart?: number; selectionEnd?: number; request?: string;
} = {}): string {
    const draft = String(lyrics).replace(/\r\n?/g, '\n').slice(0, MAX_LYRICS);
    if (!Number.isInteger(selectionStart) || !Number.isInteger(selectionEnd)) return '';
    const start = Math.max(0, Math.min(draft.length, selectionStart as number));
    const end = Math.max(start, Math.min(draft.length, selectionEnd as number));
    const selected = draft.slice(start, end);
    const editingRequest = String(request).replace(/\r\n?/g, '\n').trim().slice(0, MUSIC_LYRIC_ASSISTANT_REQUEST_MAX);
    if (!selected.trim() || !editingRequest) return '';
    const before = [
        'Replace only the selected lines in lyrics I wrote or own.',
        '',
        'Editing request:', editingRequest,
        '',
        'Rules:',
        '- Preserve the surrounding lyrics exactly; return only replacement text for the selected range.',
        '- Do not imitate a living artist or reproduce lyrics not included below.',
        `- Put the replacement only between “${MUSIC_REPLACEMENT_START}” and “${MUSIC_REPLACEMENT_END}”.`,
        '',
        'SELECTED RANGE', selected, 'END SELECTED RANGE',
    ].join('\n');
    const after = ['', 'Required response shape:', MUSIC_REPLACEMENT_START, '[replacement lines only]', MUSIC_REPLACEMENT_END].join('\n');
    const contextLabelLength = '\n\nDRAFT CONTEXT\n\nEND DRAFT CONTEXT\n'.length;
    const contextBudget = Math.max(0, MUSIC_LYRIC_ASSISTANT_PROMPT_MAX - before.length - after.length - contextLabelLength);
    const context = draft.length <= contextBudget
        ? draft
        : `${draft.slice(0, Math.floor(contextBudget / 2))}\n[…context shortened…]\n${draft.slice(-(Math.ceil(contextBudget / 2) - 23))}`;
    return `${before}\n\nDRAFT CONTEXT\n${context}\nEND DRAFT CONTEXT\n${after}`;
}

export function replaceMusicLyricSelection(source: string, start: number, end: number, replacement: string, maxLength = MAX_LYRICS): string {
    const text = String(source || '');
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) return '';
    const replacementText = String(replacement || '');
    if (!replacementText || !Number.isInteger(maxLength) || maxLength < 1) return '';
    const next = `${text.slice(0, start)}${replacementText}${text.slice(end)}`;
    return next.length <= maxLength ? next : '';
}
