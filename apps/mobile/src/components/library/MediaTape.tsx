import { useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { tapeLook } from '../../lib/tapeLook';
import { tapeParts } from '../../theme';
import { usePreviewClock, usePreviewsPaused } from '../../lib/previewMotion';
import { Icon, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';

// Every measure of the drawing is a share of its width, so one drawing serves a row and a grid tile.
const WIDTH_SHARE = 0.86;
const HEIGHT_SHARE = 0.62;
type Look = ReturnType<typeof tapeLook>;

// The printed band on a label: three layouts, so a shelf of tapes does not repeat itself.
function Band({ look }: { look: Look }) {
    const { fill, glow, pattern } = look;
    if (pattern === 0) return <View style={s.fill}>{[fill, glow, fill].map((color, n) => <View key={n} style={[s.grow, { backgroundColor: color }]} />)}</View>;
    if (pattern === 1) return <View style={[s.fill, { backgroundColor: fill }]}>{[s.slashA, s.slashB].map((place, n) => <View key={n} style={[s.slash, place, { backgroundColor: glow }]} />)}</View>;
    return <View style={[s.fill, { backgroundColor: glow }]}><View style={[s.part, { backgroundColor: fill }]} /></View>;
}

function Reel({ size, moving }: { size: number; moving: boolean }) {
    const rotate = usePreviewClock(moving).interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
    const hub = size * 0.66;
    return <View style={[s.centre, { width: size, height: size, borderRadius: size / 2, backgroundColor: tapeParts.spool }]}>
        <Animated.View style={[s.centre, { width: hub, height: hub, borderRadius: hub / 2, backgroundColor: tapeParts.paper, transform: [{ rotate: moving ? rotate : '0deg' }] }]}>
            {[0, 60, 120].map(deg => <View key={deg} style={[s.spoke, { height: hub * 0.86, width: Math.max(1, hub * 0.1), transform: [{ rotate: `${deg}deg` }] }]} />)}
        </Animated.View>
    </View>;
}

// Decoration only: the row or tile around it carries the name and the controls.
function Backdrop({ look, testID, children }: { look: Look; testID: string; children: (width: number, height: number) => React.ReactNode }) {
    const [box, setBox] = useState({ width: 0, height: 0 });
    const width = Math.min(box.width * WIDTH_SHARE, (box.height * WIDTH_SHARE) / HEIGHT_SHARE);
    return <View testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
        onLayout={event => { const { width: w, height: h } = event.nativeEvent.layout; setBox(old => old.width === w && old.height === h ? old : { width: w, height: h }); }}
        style={[s.backdrop, { backgroundColor: look.fill }]}>
        <View style={[s.glow, { backgroundColor: look.glow }]} />
        {width > 0 ? children(width, width * HEIGHT_SHARE) : null}
    </View>;
}

/** One song: a cassette in the song's own colours. `moving` turns the reels and the level meter; Reduce Motion and the pause switch keep them still. */
export function SongTape({ id, moving = false }: { id: string; moving?: boolean }) {
    const reduced = useReducedMotion();
    const paused = usePreviewsPaused();
    const on = moving && !reduced && !paused;
    const look = tapeLook(id);
    return <Backdrop look={look} testID="song-tape">{(w, h) => <><View style={[s.shell, { width: w, height: h, borderRadius: w * 0.06 }]}>
        <View style={[s.label, { left: w * 0.08, right: w * 0.08, top: h * 0.1, height: h * 0.56, borderRadius: w * 0.03 }]}>
            <View style={[s.line, { left: w * 0.06, width: w * 0.5, top: h * 0.07, height: Math.max(1, h * 0.03) }]} />
            <View style={[s.band, { top: h * 0.18, bottom: h * 0.05 }]}><Band look={look} /></View>
        </View>
        <View style={[s.window, { left: w * 0.19, right: w * 0.19, top: h * 0.32, height: h * 0.25, borderRadius: h * 0.125, paddingHorizontal: h * 0.02 }]}>
            <Reel size={h * 0.22} moving={on} /><Reel size={h * 0.22} moving={on} />
        </View>
        <View style={[s.foot, { left: w * 0.22, right: w * 0.22, height: h * 0.2, borderTopLeftRadius: w * 0.02, borderTopRightRadius: w * 0.02 }]} />
    </View>{on ? <Meter height={w * 0.13} /> : null}</>}</Backdrop>;
}

/** A video with no picture yet: a clapperboard, never a tape, so audio and video differ at a glance. */
export function VideoCover() {
    const styles = useThemedStyles(sheets);
    return <View testID="video-cover" style={styles.cover} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Icon name="slate" size={36} /></View>;
}

// A level meter: each bar rises and falls once or twice per turn of the reels.
const LEVELS = [[0.3, 1, 0.3], [0.9, 0.3, 0.9], [0.5, 0.9, 0.5], [1, 0.4, 1]];
function Meter({ height }: { height: number }) {
    const clock = usePreviewClock(true);
    return <View testID="song-meter" style={[s.meter, { height }]}>{LEVELS.map((levels, n) => <Animated.View key={n} style={[s.bar, { transform: [{ scaleY: clock.interpolate({ inputRange: [0, 0.5, 1], outputRange: levels }) }] }]} />)}</View>;
}

const s = StyleSheet.create({
    backdrop: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    glow: { position: 'absolute', width: '80%', aspectRatio: 1, borderRadius: 999, right: '-30%', top: '-35%', opacity: 0.45 },
    shell: { backgroundColor: tapeParts.case, borderWidth: 1, borderColor: tapeParts.edge, overflow: 'hidden' },
    label: { position: 'absolute', backgroundColor: tapeParts.paper, overflow: 'hidden' },
    line: { position: 'absolute', backgroundColor: tapeParts.ink, opacity: 0.4 },
    band: { position: 'absolute', left: 0, right: 0 },
    window: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: tapeParts.ink },
    foot: { position: 'absolute', bottom: 0, backgroundColor: tapeParts.foot },
    meter: { position: 'absolute', left: '8%', bottom: '5%', flexDirection: 'row', gap: 2, alignItems: 'flex-end' },
    bar: { width: 3, height: '100%', borderRadius: 2, backgroundColor: tapeParts.paper, transformOrigin: 'bottom' },
    centre: { alignItems: 'center', justifyContent: 'center' },
    spoke: { position: 'absolute', backgroundColor: tapeParts.ink },
    fill: { flex: 1, overflow: 'hidden' },
    grow: { flex: 1 },
    part: { width: '62%', height: '100%' },
    slash: { position: 'absolute', top: '-50%', height: '200%', width: '9%', transform: [{ rotate: '35deg' }] },
    slashA: { left: '62%' },
    slashB: { left: '80%' },
});
const sheets = themedStyles(p => ({ cover: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: p.surface } }));
