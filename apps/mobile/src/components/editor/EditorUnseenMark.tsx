import { StyleSheet, Text, View } from 'react-native';
import { HEADER_MAX_FONT_SCALE } from '../../lib/a11y';
import type { Stretch } from '../../lib/editorUnseen';
import { t } from '../../lib/i18n';
import { Icon } from '../ui/Icon';

/** One unseen stretch of a clip on the timeline, in points from the start of its block. */
export type UnseenPart = { readonly from: number; readonly left: number; readonly width: number };
/** Room for the sign alone, and for the sign with its word. */
const SIGN = 28, SIGN_AND_WORD = 92, INSET = 4;

export function unseenParts(item: { start: number; len: number }, stretches: readonly Stretch[] | undefined, ppf: number, size: number): UnseenPart[] {
    return (stretches ?? []).map(({ from, to }) => ({ from: Math.max(from, item.start), to: Math.min(to, item.start + item.len) })).filter(({ from, to }) => to > from)
        .map(({ from, to }) => ({ from, left: (from - item.start) * ppf, width: Math.min((to - from) * ppf, size - (from - item.start) * ppf) }));
}

/** What a screen reader says after the clip's name and place. */
export function unseenNote(item: { start: number; len: number }, stretches: readonly Stretch[] | undefined, hiddenRow: boolean): string {
    if (!stretches?.length) return '';
    if (hiddenRow) return t('editorSimple.hidden');
    const [first] = stretches;
    return t(first.from <= item.start && first.to >= item.start + item.len ? 'editorSimple.coveredFully' : 'editorSimple.coveredPartly');
}

/** Dims what the film does not show and names it, clear of the `room` that the clip's name or length takes at its start. */
export function UnseenStretches({ id, parts, word, room }: { id: string; parts: readonly UnseenPart[]; word: string; room: number }) {
    return <>{parts.map(({ from, left, width }) => {
        const inset = Math.max(INSET, room - left), space = width - inset;
        return <View key={from} testID={`unseen-${id}-${from}`} pointerEvents="none" style={[local.stretch, { left, width, paddingLeft: inset }]}>
            {space < SIGN ? null : <View style={[local.tag, { maxWidth: space }]}><Icon name="eyeOff" size={16} tint="#ffffff" />
                {space < SIGN_AND_WORD ? null : <Text style={local.word} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>{word}</Text>}</View>}
        </View>;
    })}</>;
}

const local = StyleSheet.create({
    stretch: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center', alignItems: 'flex-start', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
    tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 4, backgroundColor: 'rgba(0, 0, 0, 0.6)' },
    word: { flexShrink: 1, color: '#ffffff', fontSize: 12, fontWeight: '600' },
});
