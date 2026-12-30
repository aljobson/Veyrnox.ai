import { WORD_STYLE, distributeWords } from '../../../../app/veyrnox/_lib/editorWords.mjs';
import { TEXT_DEFAULTS } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { mergedTextStyle } from './editorTextEdit';
import type { TextClip } from './nativeEditorModel';

export type CaptionPresetId = 'clean' | 'shadow' | 'highlight' | 'karaoke' | 'oneWord' | 'pop' | 'poster' | 'classic' | 'subtitle' | 'box' | 'mint'
    | 'neon' | 'glow' | 'softGlow' | 'elegant' | 'typewriter';
type WordStyle = NonNullable<TextClip['wordStyle']>;
export type CaptionPreset = { id: CaptionPresetId; style: NonNullable<TextClip['style']>; wordStyle: WordStyle };

const PLAIN: WordStyle = Object.freeze({ mode: 'none', color: WORD_STYLE.color });
const words = (mode: WordStyle['mode'], color: string): WordStyle => Object.freeze({ mode, color });
const preset = (id: CaptionPresetId, style: TextClip['style'], wordStyle = PLAIN): CaptionPreset =>
    Object.freeze({ id, style: Object.freeze({ ...TEXT_DEFAULTS, ...style }) as CaptionPreset['style'], wordStyle });

/** Whole looks: the lettering, and what happens to each word as it is spoken. */
export const CAPTION_PRESETS: readonly CaptionPreset[] = Object.freeze([
    preset('clean', { strokeWidth: 2 }),
    preset('shadow', { strokeWidth: 0, shadowOpacity: .85, shadowBlur: 6, shadowX: 3, shadowY: 3 }),
    preset('highlight', { strokeWidth: 3 }, words('highlight', '#ffe66d')),
    preset('karaoke', { strokeWidth: 3 }, words('karaoke', '#32d6c5')),
    preset('oneWord', { font: 'Impact', strokeWidth: 4 }, words('word', '#ffffff')),
    preset('pop', { font: 'Impact', italic: true, color: '#ffe66d', strokeWidth: 5 }, words('highlight', '#ff8bd1')),
    preset('poster', { font: 'Impact', strokeWidth: 6, letterSpacing: 1 }),
    preset('classic', { background: '#000000', backgroundOpacity: .72, strokeWidth: 0 }),
    preset('subtitle', { background: '#000000', backgroundOpacity: .55, strokeWidth: 0, weight: 'normal' }),
    preset('box', { color: '#101827', background: '#ffffff', backgroundOpacity: .92, strokeWidth: 0 }),
    preset('mint', { color: '#101827', background: '#32d6c5', backgroundOpacity: .95, strokeWidth: 0 }),
    preset('neon', { color: '#32d6c5', background: '#101827', backgroundOpacity: .78, stroke: '#000000', strokeWidth: 1 }),
    preset('glow', { font: 'Impact', italic: true, color: '#ffe66d', strokeWidth: 0, shadowColor: '#ffb800', shadowOpacity: 1, shadowBlur: 14, shadowX: 0, shadowY: 0 }),
    preset('softGlow', { font: 'Georgia', weight: 'normal', strokeWidth: 0, shadowColor: '#ffffff', shadowOpacity: .8, shadowBlur: 12, shadowX: 0, shadowY: 0 }),
    preset('elegant', { font: 'Times New Roman', weight: 'normal', italic: true, strokeWidth: 0, shadowOpacity: .7, shadowBlur: 5, shadowX: 1, shadowY: 1 }),
    preset('typewriter', { font: 'Courier New', background: '#000000', backgroundOpacity: .6, strokeWidth: 0, weight: 'normal' }),
]);

/** What the picture does with this caption's words. Without timed words nothing can follow the speech, unless the person asked for it. */
export function wordStyleOf(item: Pick<TextClip, 'words' | 'wordStyle'>): WordStyle {
    return item.words?.length || item.wordStyle ? { ...WORD_STYLE, ...item.wordStyle } as WordStyle : PLAIN;
}

export function captionPresetOf(item: Pick<TextClip, 'style' | 'words' | 'wordStyle'>): CaptionPresetId | null {
    const style = mergedTextStyle(item), said = wordStyleOf(item);
    return CAPTION_PRESETS.find(({ style: wanted, wordStyle }) => {
        const full = mergedTextStyle({ style: wanted });
        return said.mode === wordStyle.mode && (said.mode === 'none' || said.color.toLowerCase() === wordStyle.color.toLowerCase())
            && (Object.keys(full) as (keyof typeof full)[]).every(key => full[key] === style[key]);
    })?.id ?? null;
}

/** The words this caption needs before it can follow the speech. A caption too short to time keeps its plain text. */
export function timedFor(item: TextClip, mode: WordStyle['mode']): Pick<TextClip, 'words' | 'wordsEstimated'> {
    if (mode === 'none' || item.words?.length) return {};
    const timed = distributeWords(item);
    return 'error' in timed ? {} : timed as Pick<TextClip, 'words' | 'wordsEstimated'>;
}

/** Whether choosing this again would still do something: a caption lost its timed words, so it no longer follows the speech. */
export const needsTiming = (captions: readonly TextClip[], mode: WordStyle['mode']) => captions.some(item => !!timedFor(item, mode).words);

/** The timed words after the text is retyped. The same number of words keeps its moments, so mending a typo costs no timing. */
export function retimedFor(item: TextClip, text: string): Pick<TextClip, 'words' | 'wordsEstimated'> {
    const said = text.trim().split(/\s+/).filter(Boolean), before = item.words ?? [];
    if (before.length && before.length === said.length && before.every(word => !/\s/.test(word.text.trim()))) return { words: before.map((word, index) => ({ ...word, text: said[index] })) };
    return said.length ? timedFor({ ...item, text, words: [] }, item.wordStyle?.mode ?? 'none') : {};
}
