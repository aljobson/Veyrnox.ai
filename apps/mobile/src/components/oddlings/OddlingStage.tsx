import { Canvas, Fill, Group, Picture, RadialGradient, vec } from '@shopify/react-native-skia';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';
import { STAGE_WALL } from '../../../../../app/veyrnox/_lib/oddlingStageGeometry.js';
import { prepareStage, type StageFocus, type StageScene } from '../../lib/oddlings/stageNative';
import type { Picks } from '../../lib/oddlingsBuilder';
import { useReducedMotion } from '../ui/useReducedMotion';

const MOVE = { duration: 340, easing: Easing.out(Easing.cubic) }; // the camera's move from the whole body to the face

interface Props { picks: Picks; focus?: StageFocus; label?: string; attempt?: number; onStatus?: (scene: StageScene) => void }

/** The live Oddling figure. It fills its parent, and keeps the last figure on screen until the next one is ready, so a pick never flashes empty. */
export function OddlingStage({ picks, focus = 'body', label, attempt = 0, onStatus }: Props) {
    const still = useReducedMotion();
    const [size, setSize] = useState([0, 0]);
    const [scene, setScene] = useState<StageScene | null>(null);
    const status = useRef(onStatus), shown = useRef(false);
    const left = useSharedValue(0), top = useSharedValue(0), wide = useSharedValue(1), high = useSharedValue(1);
    useEffect(() => { status.current = onStatus; }, [onStatus]);
    useEffect(() => {
        let live = true;
        void prepareStage(picks).then((next) => { if (live) { setScene(next); status.current?.(next); } });
        return () => { live = false; };
    }, [picks, attempt]);
    useEffect(() => {
        if (!scene) return;
        const moving = shown.current && !still;
        shown.current = true;
        [left, top, wide, high].forEach((value, i) => { value.value = moving ? withTiming(scene.frames[focus][i], MOVE) : scene.frames[focus][i]; });
    }, [scene, focus, still, left, top, wide, high]);
    const [width, height] = size;
    const camera = useDerivedValue(() => {
        const scale = Math.min(width / wide.value, height / high.value);
        return [{ translateX: (width - wide.value * scale) / 2 - left.value * scale }, { translateY: (height - high.value * scale) / 2 - top.value * scale }, { scale }];
    }, [width, height]);
    return (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={({ nativeEvent: { layout } }) => setSize([layout.width, layout.height])}
            accessible={Boolean(label)} accessibilityRole={label ? 'image' : undefined} accessibilityLabel={label} importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}>
            {width > 0 && height > 0 ? <Canvas style={StyleSheet.absoluteFill}>
                <Fill><RadialGradient c={vec(width / 2, height * 0.38)} r={Math.max(width, height) * 0.75} colors={STAGE_WALL} /></Fill>
                {scene ? <Group transform={camera}><Picture picture={scene.picture} /></Group> : null}
            </Canvas> : null}
        </View>
    );
}
