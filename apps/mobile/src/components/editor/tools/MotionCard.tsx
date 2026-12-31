import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { evaluatedReveal, evaluatedTransform } from '../../../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { revealedLength } from '../../../../../../app/veyrnox/_lib/editorMotionRecipes.mjs';
import { touchTarget } from '../../../lib/a11y';
import { rawText } from '../../../lib/i18n';
import { studioColors as colors } from '../../../theme';
import { coveredText } from '../CaptionWords';
import { CONTROL_FILL, styles } from '../fullEditorStyles';
import type { MotionLook } from './motionLooks';

export const CARD_HEIGHT = 72;
/** One showing lasts two seconds; the cards draw at half the editor's frame rate, which is enough at this size. */
const SHOWING = 60, STEP = 2, STEP_MS = 1000 * STEP / 30, SETTLED = SHOWING / 2;

/** The frame every card shows, so one timer drives them all. Held on a settled frame when motion is reduced. */
export function useMotionFrame(moving: boolean) {
    const [frame, setFrame] = useState(0);
    useEffect(() => {
        if (!moving) return;
        const timer = setInterval(() => setFrame(value => (value + STEP) % SHOWING), STEP_MS);
        return () => clearInterval(timer);
    }, [moving]);
    return moving ? frame : SETTLED;
}

/** A title moving exactly as the clip will, from the same recipes the preview and the export use. */
export function MotionCard({ name, look, sample, frame, width, selected, disabled, onPress }: {
    name: string; look?: MotionLook; sample: string; frame: number; width: number; selected: boolean; disabled?: boolean; onPress(): void;
}) {
    const item = { text: sample, len: SHOWING, animation: look ? { in: look.in ?? 'none', out: look.out ?? 'none', duration: Math.min(look.duration ?? 15, SHOWING / 2), combo: look.combo ?? 'none', period: Math.min(look.period ?? SHOWING, SHOWING), amount: look.amount ?? .5 } : undefined };
    const move = evaluatedTransform(item, frame), shown = evaluatedReveal(item, frame), length = revealedLength(item, frame);
    return <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ selected, disabled: !!disabled }} disabled={disabled} onPress={onPress}
        style={({ pressed }) => [touchTarget, local.card, { width }, pressed && styles.pressed]}>
        <View pointerEvents="none" style={[local.stage, selected && local.stageSelected]}>
            <View testID={`motion-${look?.id ?? 'none'}`} style={{ opacity: move.opacity, transform: [{ translateX: (move.x - .5) * width }, { translateY: (move.y - .5) * CARD_HEIGHT }, { rotate: `${move.rotation}deg` }, { scale: move.scale }] }}>
                <Text accessible={false} numberOfLines={1} maxFontSizeMultiplier={1} style={local.sample}>{rawText(sample.slice(0, length))}{length < sample.length ? <Text style={coveredText}>{rawText(sample.slice(length))}</Text> : null}</Text>
            </View>
            {/* A wipe covers the part that is not uncovered yet. */}
            {shown.width < 1 || shown.height < 1 ? <>
                <View style={[local.cover, { top: 0, bottom: 0, left: 0, width: `${shown.x * 100}%` }]} /><View style={[local.cover, { top: 0, bottom: 0, right: 0, width: `${(1 - shown.x - shown.width) * 100}%` }]} />
                <View style={[local.cover, { left: 0, right: 0, top: 0, height: `${shown.y * 100}%` }]} /><View style={[local.cover, { left: 0, right: 0, bottom: 0, height: `${(1 - shown.y - shown.height) * 100}%` }]} />
            </> : null}
        </View>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[local.name, selected && local.nameSelected]}>{name}</Text>
    </Pressable>;
}
const local = StyleSheet.create({
    card: { gap: 4 },
    // Left and right are those of the video, also in a right-to-left language.
    stage: { direction: 'ltr', height: CARD_HEIGHT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 12, borderWidth: 2, borderColor: 'transparent', backgroundColor: CONTROL_FILL },
    stageSelected: { borderColor: colors.accent }, cover: { position: 'absolute', backgroundColor: CONTROL_FILL },
    sample: { color: colors.text, fontSize: 17, fontWeight: '700' },
    name: { color: colors.body, fontSize: 12, fontWeight: '600', textAlign: 'center' }, nameSelected: { color: colors.accent },
});
