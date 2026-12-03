import { useRef } from 'react';
import { I18nManager, PanResponder, View } from 'react-native';
import { Button, Text, themedStyles, useThemedStyles } from '../../ui';
import { rawText, t } from '../../../lib/i18n';
import { ds } from '../../../theme';

const SIDEWAYS = 6, THUMB = 24;
interface Props {
    readonly testID: string; readonly label: string; readonly valueText: string; readonly value: number; readonly min: number; readonly max: number;
    readonly step: number; readonly disabled?: boolean; readonly onChange: (value: number) => void;
}
/** Only a sideways drag moves it: scrolling the form with a finger on it must not change the part that was priced. */
export function PartSlider({ testID, label, valueText, value, min, max, step, disabled = false, onChange }: Props) {
    const s = useThemedStyles(sheets);
    const width = useRef(1);
    const start = useRef(0);
    const live = useRef({ value, min, max, step, disabled, onChange });
    live.current = { value, min, max, step, disabled, onChange };
    const set = (next: number) => {
        const now = live.current;
        const stepped = Math.min(now.max, Math.max(now.min, now.min + Math.round((next - now.min) / now.step) * now.step));
        if (!now.disabled && stepped !== now.value) now.onChange(stepped);
    };
    const responder = useRef(PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => !live.current.disabled && Math.abs(g.dx) > SIDEWAYS && Math.abs(g.dx) > 2 * Math.abs(g.dy),
        onPanResponderGrant: () => { start.current = live.current.value; },
        onPanResponderMove: (_e, g) => set(start.current + ((I18nManager.isRTL ? -g.dx : g.dx) / width.current) * (live.current.max - live.current.min)),
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
    })).current;
    const share = max > min ? (value - min) / (max - min) : 0;
    const button = (icon: 'minus' | 'plus', by: number) => <Button variant="secondary" size="md" disabled={disabled || (by < 0 ? value <= min : value >= max)} label={icon === 'minus' ? '−' : '+'}
        accessibilityLabel={t(icon === 'minus' ? 'musicVideo.less' : 'musicVideo.more', { name: rawText(label) })} onPress={() => set(value + by)} />;
    return <View style={s.group}>
        <View style={s.head}><Text variant="bodyStrong">{label}</Text><Text tone="secondary">{valueText}</Text></View>
        <View style={s.row}>
            {button('minus', -step)}
            <View testID={testID} accessible accessibilityRole="adjustable" accessibilityLabel={rawText(label)} accessibilityValue={{ text: rawText(valueText) }} accessibilityState={{ disabled }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={e => set(live.current.value + (e.nativeEvent.actionName === 'increment' ? step : -step))}
                onLayout={e => { width.current = Math.max(1, e.nativeEvent.layout.width - THUMB); }} style={s.hit} {...responder.panHandlers}>
                <View pointerEvents="none" style={s.track}><View style={[s.fill, { width: `${share * 100}%` }, disabled && s.off]} /></View>
                <View pointerEvents="none" style={s.rail}><View style={[s.thumb, { start: `${share * 100}%` }, disabled && s.off]} /></View>
            </View>
            {button('plus', step)}
        </View>
    </View>;
}
const sheets = themedStyles(p => ({
    group: { gap: ds.space.xs },
    head: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: ds.space.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    hit: { flex: 1, height: 44, justifyContent: 'center' },
    track: { height: 4, marginHorizontal: THUMB / 2, borderRadius: ds.radius.pill, backgroundColor: p.borderStrong, overflow: 'hidden' },
    fill: { height: 4, backgroundColor: p.accent },
    rail: { position: 'absolute', start: 0, end: THUMB, top: (44 - THUMB) / 2, height: THUMB },
    thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: p.accent },
    off: { opacity: 0.4 },
}));
