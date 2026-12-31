import { useEffect, useRef, useState } from 'react';
import { I18nManager, PanResponder, StyleSheet, Text, View } from 'react-native';
import { studioColors as colors, ds, type } from '../../../theme';
import { touchTarget } from '../../../lib/a11y';
import { rawText } from '../../../lib/i18n/translate';
import { sliderValue, stepValue } from './sliderMath';
export type SliderProps = {
    label: string; value: number; min: number; max: number; step: number; snaps?: number[];
    format(value: number): string; disabled?: boolean; onChange(value: number): void;
    /** Shown instead of the value when the things being changed differ, such as "6–10". Letting go anywhere then applies. */
    range?: string;
    /**
     * Set this inside a pop-up sheet (`Modal`). The sheet itself takes every touch when the finger goes down, and React
     * Native then never asks a view inside it again, so there the slider must take the touch at the start.
     */
    inModal?: boolean;
};
/** In a sheet, the sideways distance in points before a touch counts as a drag. A tap or an up and down move changes nothing. */
const DRAG_START = 2;
/** In a language read from right to left the track starts on the right, so a touch is measured from there. */
export const sideways = (dx: number) => I18nManager.isRTL ? -dx : dx;
export const fromStart = (x: number, width: number) => I18nManager.isRTL ? width - x : x;
export function Slider(props: SliderProps) {
    const { label, value, min, max, step, format, onChange, range } = props;
    const disabled = !!props.disabled || min >= max;
    const [live, setLive] = useState(value);
    const current = useRef(props); current.current = { ...props, disabled };
    const width = useRef(0), dragged = useRef(value), origin = useRef(0), active = useRef(false), lastDx = useRef(0), touchX = useRef(0);
    useEffect(() => { if (!active.current) { setLive(value); dragged.current = value; } }, [value]);
    const startDrag = (locationX: number, dx: number) => {
        const p = current.current;
        active.current = true; lastDx.current = dx; origin.current = locationX - dx;
        dragged.current = sliderValue(locationX, width.current, p.min, p.max, p.step, p.snaps, p.step / 2, { value: p.value, delta: dx });
        setLive(dragged.current);
    };
    const [responder] = useState(() => PanResponder.create({
        onStartShouldSetPanResponder: () => !!current.current.inModal && !current.current.disabled,
        onMoveShouldSetPanResponder: (_, gesture) => !current.current.disabled && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderGrant: (event, gesture) => {
            if (current.current.disabled) return;
            if (current.current.inModal) { active.current = false; touchX.current = fromStart(event.nativeEvent.locationX, width.current); }
            else startDrag(fromStart(event.nativeEvent.locationX, width.current), sideways(gesture.dx));
        },
        onPanResponderMove: (_, gesture) => {
            const p = current.current, dx = sideways(gesture.dx);
            if (p.disabled) return;
            if (!active.current) {
                if (p.inModal && Math.abs(dx) >= DRAG_START && Math.abs(dx) > Math.abs(gesture.dy)) startDrag(touchX.current + dx, dx);
                return;
            }
            dragged.current = sliderValue(origin.current + dx, width.current, p.min, p.max, p.step, p.snaps, p.step / 2,
                { value: dragged.current, delta: dx - lastDx.current });
            lastDx.current = dx; setLive(dragged.current);
        },
        onPanResponderTerminationRequest: () => !active.current,
        onPanResponderRelease: () => {
            if (active.current && !current.current.disabled && (current.current.range || dragged.current !== current.current.value)) current.current.onChange(dragged.current);
            active.current = false; setLive(current.current.value);
        },
        onPanResponderTerminate: () => { active.current = false; setLive(current.current.value); },
    }));
    const shown = range && live === value ? range : format(live);
    const percent = max > min ? Math.max(0, Math.min(100, (live - min) / (max - min) * 100)) : 0;
    return <View style={styles.field}>
        <View style={styles.heading}><Text style={styles.label}>{label}</Text><Text style={styles.value}>{shown}</Text></View>
        <View {...responder.panHandlers} onLayout={event => { width.current = event.nativeEvent.layout.width; }}
            accessible accessibilityRole="adjustable" accessibilityLabel={rawText(label)} accessibilityState={{ disabled }}
            accessibilityValue={{ min, max, now: live, text: rawText(shown) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={event => {
                const name = event.nativeEvent.actionName;
                if (!disabled && (name === 'increment' || name === 'decrement')) {
                    const next = stepValue(value, name === 'increment' ? 1 : -1, min, max, step);
                    if (next !== value) onChange(next);
                }
            }} style={[touchTarget, styles.track, disabled && styles.disabled]}>
            <View pointerEvents="none" style={styles.rail} />
            <View pointerEvents="none" style={[styles.thumb, { left: `${percent}%` }]} />
        </View>
    </View>;
}
const styles = StyleSheet.create({
    field: { gap: ds.space.xs }, heading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: ds.space.md },
    label: { ...type.label, flexShrink: 1, color: colors.text }, value: { ...type.label, color: colors.body, fontVariant: ['tabular-nums'] },
    track: { justifyContent: 'center', marginHorizontal: ds.space.sm }, rail: { height: 4, backgroundColor: colors.border, borderRadius: 2 },
    thumb: { position: 'absolute', width: 22, height: 22, marginLeft: -11, borderRadius: 11, backgroundColor: colors.accent },
    disabled: { opacity: .4 },
});
