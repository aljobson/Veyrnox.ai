import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { tapeLook } from '../../lib/tapeLook';
import { tapeParts } from '../../theme';
import { useReducedMotion } from '../ui/useReducedMotion';

const REEL_MS = 1800;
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

function Reel({ size, playing }: { size: number; playing: boolean }) {
    const reduced = useReducedMotion();
    const turn = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        if (!playing || reduced) return;
        turn.setValue(0);
        const loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: REEL_MS, easing: Easing.linear, useNativeDriver: true }));
        loop.start();
        return () => loop.stop();
    }, [playing, reduced, turn]);
    const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
    const hub = size * 0.66;
    return <View style={[s.centre, { width: size, height: size, borderRadius: size / 2, backgroundColor: tapeParts.spool }]}>
        <Animated.View style={[s.centre, { width: hub, height: hub, borderRadius: hub / 2, backgroundColor: tapeParts.paper, transform: [{ rotate }] }]}>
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

/** One song: a cassette in the song's own colours. `playing` turns the reels; Reduce Motion keeps them still. */
export function SongTape({ id, playing = false }: { id: string; playing?: boolean }) {
    const look = tapeLook(id);
    return <Backdrop look={look} testID="song-tape">{(w, h) => <View style={[s.shell, { width: w, height: h, borderRadius: w * 0.06 }]}>
        <View style={[s.label, { left: w * 0.08, right: w * 0.08, top: h * 0.1, height: h * 0.56, borderRadius: w * 0.03 }]}>
            <View style={[s.line, { left: w * 0.06, width: w * 0.5, top: h * 0.07, height: Math.max(1, h * 0.03) }]} />
            <View style={[s.band, { top: h * 0.18, bottom: h * 0.05 }]}><Band look={look} /></View>
        </View>
        <View style={[s.window, { left: w * 0.19, right: w * 0.19, top: h * 0.32, height: h * 0.25, borderRadius: h * 0.125, paddingHorizontal: h * 0.02 }]}>
            <Reel size={h * 0.22} playing={playing} /><Reel size={h * 0.22} playing={playing} />
        </View>
        <View style={[s.foot, { left: w * 0.22, right: w * 0.22, height: h * 0.2, borderTopLeftRadius: w * 0.02, borderTopRightRadius: w * 0.02 }]} />
    </View>}</Backdrop>;
}

/** A video with no picture yet: a video tape in the video's own colours. */
export function VideoTape({ id }: { id: string }) {
    const look = tapeLook(id);
    return <Backdrop look={look} testID="video-tape">{(w, h) => <View style={[s.shell, s.video, { width: w, height: h * 0.9, borderRadius: w * 0.03, paddingHorizontal: w * 0.05 }]}>
        <View style={[s.well, { width: w * 0.25, height: h * 0.48 }]}><Reel size={w * 0.2} playing={false} /></View>
        <View style={[s.sticker, { width: w * 0.34, height: h * 0.54 }]}>
            <View style={[s.line, { left: w * 0.04, width: w * 0.22, top: h * 0.07, height: Math.max(1, h * 0.03) }]} />
            <View style={[s.band, { top: h * 0.22, bottom: h * 0.08 }]}><Band look={look} /></View>
        </View>
        <View style={[s.well, { width: w * 0.25, height: h * 0.48 }]}><Reel size={w * 0.2} playing={false} /></View>
        <View style={[s.foot, s.flap, { height: h * 0.12 }]} />
    </View>}</Backdrop>;
}

/** The printed spine of a video's box, beside its picture and never over it. */
export function VideoSpine({ id }: { id: string }) {
    const look = tapeLook(id);
    return <View testID="video-spine" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.spine}>
        <View style={s.spineBand}><Band look={look} /></View><View style={s.spineLabel} />
    </View>;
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
    flap: { left: 0, right: 0 },
    video: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    well: { backgroundColor: tapeParts.ink, borderRadius: 2, alignItems: 'center', justifyContent: 'center' },
    sticker: { backgroundColor: tapeParts.paper, borderRadius: 2, overflow: 'hidden' },
    spine: { width: 8, height: '100%', backgroundColor: tapeParts.case },
    spineBand: { position: 'absolute', left: 0, right: 0, top: '12%', height: '34%' },
    spineLabel: { position: 'absolute', left: 0, right: 0, top: '62%', height: '22%', backgroundColor: tapeParts.paper },
    centre: { alignItems: 'center', justifyContent: 'center' },
    spoke: { position: 'absolute', backgroundColor: tapeParts.ink },
    fill: { flex: 1, overflow: 'hidden' },
    grow: { flex: 1 },
    part: { width: '62%', height: '100%' },
    slash: { position: 'absolute', top: '-50%', height: '200%', width: '9%', transform: [{ rotate: '35deg' }] },
    slashA: { left: '62%' },
    slashB: { left: '80%' },
});
