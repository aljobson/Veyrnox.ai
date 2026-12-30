import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { t } from '../../../lib/i18n';
import { touchTarget } from '../../../lib/a11y';
import { CAPTION_PRESETS, captionPresetOf, needsTiming, type CaptionPreset } from '../../../lib/editorCaptionPresets';
import { editorTextPreviewStyle } from '../../../lib/editorTextPreview';
import type { TextClip, Timeline } from '../../../lib/nativeEditorModel';
import { pictureAt } from '../../../lib/timelineStrip';
import { studioColors as colors } from '../../../theme';
import { CONTROL_FILL, styles } from '../fullEditorStyles';
import { useClipPicture, type ClipPictures } from '../useClipPicture';
import type { CaptionActions } from './useCaptionActions';

const SAMPLE_LETTERS = 14, SAMPLE_SIZE = 6;

/** The first words of a caption, as many as a card has room for. */
export function sampleWords(text: string): readonly string[] {
    const words = text.trim().split(/\s+/), tooMany = words.findIndex((_, index) => index > 0 && words.slice(0, index + 1).join(' ').length > SAMPLE_LETTERS);
    return tooMany < 0 ? words : words.slice(0, tooMany);
}

/** The caption on screen, else the next one, else the last. */
export function captionNear(captions: readonly TextClip[], frame: number): TextClip | undefined {
    const inOrder = [...captions].sort((a, b) => a.start - b.start);
    return inOrder.find(item => frame < item.start + item.len) ?? inOrder.at(-1);
}

/** Every ready-made caption look, drawn with the person's own words on their own video. One tap gives it to every caption. */
export function CaptionPresetSection({ timeline, captions, selected, actions, pictures }:
    { timeline: Timeline; captions: readonly TextClip[]; selected?: TextClip; actions: CaptionActions; pictures?: ClipPictures }) {
    const [playhead] = useState(() => pictures?.playhead() ?? 0);
    const sample = selected?.caption ? selected : captionNear(captions, playhead);
    const onScreen = !!sample && playhead >= sample.start && playhead < sample.start + sample.len;
    const picture = useClipPicture(pictureAt(timeline, onScreen || !sample ? playhead : sample.start), pictures);
    const chosen = captions.map(captionPresetOf), active = chosen.every(id => id === chosen[0]) ? chosen[0] : null;
    const words = sampleWords(sample?.text ?? '');
    return <View accessibilityRole="radiogroup" accessibilityLabel={t('editorCaptionTools.stylePicker')} style={local.grid}>
        {CAPTION_PRESETS.map(preset => {
            const label = t(`editorCaptionTools.style.${preset.id}` as Parameters<typeof t>[0]), isActive = active === preset.id;
            return <Pressable key={preset.id} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: isActive, disabled: actions.busy }}
                disabled={actions.busy} onPress={() => { if (!isActive || needsTiming(captions, preset.wordStyle.mode)) actions.preset(preset); }} style={({ pressed }) => [touchTarget, local.card, pressed && styles.pressed]}>
                <View pointerEvents="none" style={[local.picture, isActive && local.pictureActive]}>
                    {picture ? <Image testID="preset-picture" source={picture} cachePolicy="memory" contentFit="cover" style={StyleSheet.absoluteFill} /> : null}
                    <PresetSample preset={preset} words={words} />
                </View>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[local.name, isActive && local.nameActive]}>{label}</Text>
            </Pressable>;
        })}
    </View>;
}

/** The look a moment into the caption: the first word is being said. */
function PresetSample({ preset: { style, wordStyle }, words }: { preset: CaptionPreset; words: readonly string[] }) {
    const [first = '', ...rest] = words, said = wordStyle.mode !== 'none', alone = wordStyle.mode === 'word';
    return <Text accessible={false} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.6} maxFontSizeMultiplier={1}
        style={editorTextPreviewStyle(style, SAMPLE_SIZE, Platform.OS, { outline: true })}>
        <Text style={said ? { color: wordStyle.color } : undefined}>{first}</Text>{alone || !rest.length ? '' : ` ${rest.join(' ')}`}
    </Text>;
}

const local = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    card: { flexBasis: '30%', flexGrow: 1, gap: 4 },
    picture: { height: 84, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', paddingHorizontal: 6, borderRadius: 12, borderWidth: 2, borderColor: 'transparent', backgroundColor: CONTROL_FILL },
    pictureActive: { borderColor: colors.accent },
    name: { color: colors.body, fontSize: 12, fontWeight: '600', textAlign: 'center' }, nameActive: { color: colors.accent },
});
