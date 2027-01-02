import { editorTrackLabel } from '../../lib/editorTrackLabel';
import { rawText } from '../../lib/i18n/translate';
import { memo, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { formatNumber, plural, t } from '../../lib/i18n';
import { playSelection } from '../../lib/haptics';
import { SOUND_ROW, TRACK_ROW, hiddenLabelIds, landingTop, rowAt, rowsHeight, showsOwnSound, timelineRows, trimHandleWidth, type TimelineRow } from '../../lib/editorTimelineLayout';
import { dropItems } from '../../lib/editorDragDrop';
import { canTrim, formatTimecode, frameAtX, mainTrackId, moveItems, movingSelections, pullTrimHandle, snapTo } from '../../lib/editorTimeline';
import { edgeStep, revealOffset } from '../../lib/editorRowsScroll';
import type { UnseenClips } from '../../lib/editorUnseen';
import { shortLength, stripTiles, stripWindow, type StripTile, type StripWindow, waveformBars } from '../../lib/timelineStrip';
import { clipAt, moveClip, type Clip, type Selection, type TextClip, type Timeline, type EditorTrack, type TrackKind } from '../../lib/nativeEditorModel';
import { studioColors as colors } from '../../theme';
import { HEADER_MAX_FONT_SCALE } from '../../lib/a11y';
import { Icon } from '../ui/Icon';
import { useReducedMotion } from '../ui/useReducedMotion';
import { UnseenStretches, unseenNote, unseenParts } from './EditorUnseenMark';
import type { RowsScroll } from './useRowsScroll';
import { styles } from './fullEditorStyles';

type Props = {
    timeline: Timeline; selections: readonly Selection[]; ppf: number; total: number; frame: number; playing: boolean; snap: boolean; ripple?: 'none' | 'lane' | 'all';
    analysisMarks?: readonly AnalysisMark[];
    clipRanges?: readonly ClipRangeBand[];
    onGestureActive?(active: boolean): void;
    // A sound's cover, shown at the start of its block. Absent: text only.
    clipThumb?(mediaId: string): ReactNode;
    // The pictures of a clip on a video track, laid along it. Absent: text only.
    // `plain` is what the block says without pictures, `over` what it says on top of them.
    clipStrip?(mediaId: string, tiles: readonly StripTile[], words: { plain: ReactNode; over: ReactNode }): ReactNode;
    waveforms?: Readonly<Record<string, readonly number[]>>;
    /** When each clip is not seen in the film. Those stretches are dimmed and say why. */
    unseen?: UnseenClips;
    // Tapping a track name; the screen decides what that does (remove an empty extra track).
    onTrackPress?(trackId: string): void;
    onToggleTrackMute?(trackId: string): void;
    // ByeCut keeps adding in context: every fixed track header exposes the action even when the lane scrolls.
    onAddToTrack?(kind: TrackKind, trackId: string): void;
    /** Simple view: the playhead stays still beside the track buttons and the footage scrolls under it. */
    centred?: boolean;
    onNewLayer?(): void;
    /** The scroller the rows are in. Absent: they are never scrolled from here. */
    rowsScroll?: RowsScroll;
    onSeek(frame: number): void; onSelect(selection: Selection): void; onApply(timeline: Timeline): void; onViewport(width: number): void;
};
export type AnalysisMark = { frame: number; kind: 'hard' | 'possible'; selected: boolean };
export type ClipRangeBand = { id: string; startFrame: number; endFrame: number; rank: number; selected: boolean };
type Gesture = {
    selection: Selection; timeline: Timeline; selections: readonly Selection[]; edge?: 'in' | 'out';
    // `top`: where in the timeline the finger went down, counted from the first row.
    x: number; y: number; top: number; active: boolean; abandoned: boolean; snapped: boolean;
    /** Where the rows were scrolled to when the finger went down, and how far the finger has gone since. */
    rowsAt: number; dx: number; dy: number; locked: boolean;
    timer?: ReturnType<typeof setTimeout>; preview?: Timeline | null; saved?: Timeline | null;
};
const RULER = 32, CLIP_TOP = 6, CLIP_HEIGHT = 44;
/** A finger that holds still still moves a little. */
const STILL = 4;
const EDGE_TICK_MS = 16;
const SOUND_TOP = CLIP_TOP + CLIP_HEIGHT + 3, SOUND_HEIGHT = 28;
// Simple view: the track buttons are a fixed column at the left edge and the fixed playhead stands just after them.
const LEAD = 76;
// What the name or the length at the start of a clip takes up before a sign fits beside it, and a clip's own padding.
const NAME_ROOM = 80, LENGTH_ROOM = 68, PADDING = 8;
// The solid part of a trim handle. The touch area around it is wider (trimHandleWidth).
const GRIP = 16;
// Shared, so a missing prop does not look like a new one on every tick.
const NO_MARKS: readonly AnalysisMark[] = [], NO_RANGES: readonly ClipRangeBand[] = [], NO_WAVEFORMS: NonNullable<Props['waveforms']> = {}, NOTHING_LIFTED: readonly string[] = [], ALL_SEEN: UnseenClips = {};
const position = (item: Clip | TextClip, ppf: number) => ({ position: 'absolute' as const, left: item.start * ppf, top: CLIP_TOP, width: Math.max(8, item.len * ppf - 2), height: CLIP_HEIGHT });

// Further than iOS lets a finger go before it scrolls by itself, so the two never both move the timeline.
const PAN_SLOP = 16;
type Touch = {
    /** `top` is where the touched block starts inside its row. */
    begin(event: GestureResponderEvent, selection: Selection, row: number, top: number, edge?: 'in' | 'out'): void;
    move(event: GestureResponderEvent): void; release(event: GestureResponderEvent): void; cancel(): void; active(): boolean;
    panStart(event: GestureResponderEvent): void; panMove(event: GestureResponderEvent): void; panEnd(): boolean;
    /** True when the tap on an empty track opened its + action. A text track adds a title at once, so there only the + does it. */
    addTo(track: EditorTrack): boolean;
    seek(frame: number): void; nudge(selection: Selection, seconds: number): void; trim(selection: Selection, edge: 'in' | 'out', frames: number): void;
};
function Waveform({ id, peaks, start, width, tall, shown, style }: { id: string; peaks: readonly number[]; start: number; width: number; tall: number; shown: StripWindow; style?: object }) {
    return <View testID={`waveform-${id}`} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[local.waveform, style]}>
        {waveformBars(peaks, start, width, shown).map(bar => <View key={bar.left} style={[local.waveformBar, { left: bar.left, height: Math.max(2, Math.round(tall * bar.peak)) }]} />)}</View>;
}

// Playback ticks 30 times a second. Clips, pictures and waveforms do not depend on the playhead, so a tick must not
// draw them again. `touch` always holds the latest handlers, which do need the playhead.
const TimelineLanes = memo(function TimelineLanes({ timeline, rows, lifted, finger, selections, ppf, total, centred, viewport, page, clipThumb, clipStrip, waveforms, unseen, onSelect, touch }:
    Pick<Props, 'timeline' | 'selections' | 'ppf' | 'total' | 'clipThumb' | 'clipStrip' | 'onSelect'> & Required<Pick<Props, 'centred' | 'waveforms' | 'unseen'>> & { viewport: number; page: number; touch: { readonly current: Touch };
        /** The clips being held, and how far the finger has taken them. */
        rows: readonly TimelineRow[]; lifted: readonly string[]; finger: Animated.ValueXY }) {
    const emptyTap = useRef<{ x: number; page: number; y: number } | null>(null);
    const shown = stripWindow(page, viewport), carried = { zIndex: 3, opacity: .9, transform: finger.getTranslateTransform() };
    return <>
        {timeline.tracks.map((track, row) => {
            const items = timeline[track.kind].filter(item => item.trackId === track.id);
            const coveredLabels = hiddenLabelIds(items);
            return <View key={track.id} testID={`lane-${track.id}`} style={[local.row, { height: rows[row].height }, items.some(item => lifted.includes(item.id)) && local.liftedRow]}
                onStartShouldSetResponder={() => true} onResponderGrant={event => { emptyTap.current = { x: event.nativeEvent.locationX, page: event.nativeEvent.pageX, y: event.nativeEvent.pageY }; touch.current.panStart(event); }}
                onResponderMove={event => touch.current.panMove(event)} onResponderTerminationRequest={() => true} onResponderTerminate={() => { emptyTap.current = null; touch.current.panEnd(); }}
                onResponderRelease={event => { const tap = emptyTap.current, panned = touch.current.panEnd(); if (tap && !panned && Math.hypot(event.nativeEvent.pageX - tap.page, event.nativeEvent.pageY - tap.y) < 8 && (items.length || !touch.current.addTo(track))) touch.current.seek(frameAtX(tap.x, ppf, total)); emptyTap.current = null; }}>
                {!items.length ? <View pointerEvents="none" style={[styles.emptyTrack, centred && viewport > 0 && { width: viewport - 8, paddingLeft: 8 }]}>{centred ? null : <View style={styles.emptyTrackLine} />}<Text style={[styles.trackEmpty, centred && local.emptyCompact]} numberOfLines={centred ? 1 : undefined}>{t('editorParity.tapPlusAddClip')}</Text></View> : null}
                {items.map(item => {
                    const selection: Selection = { track: track.kind, id: item.id };
                    const active = selections.some(s => s.track === track.kind && s.id === item.id);
                    const name = track.kind === 'text' ? (item as TextClip).text : timeline.media[(item as Clip).mediaId ?? '']?.name || item.id;
                    const size = Math.max(8, item.len * ppf - 2);
                    const mediaId = track.kind === 'text' ? undefined : (item as Clip).mediaId;
                    const pictured = track.kind === 'video' && !!mediaId && !!clipStrip;
                    const length = shortLength(item.len, timeline.fps), covered = coveredLabels.has(item.id);
                    const dimmed = unseenParts(item, unseen[item.id], ppf, size), note = unseenNote(item, unseen[item.id], track.hidden), word = t(track.hidden ? 'editorSimple.hidden' : 'editorSimple.covered');
                    const labelled = !covered && (!pictured || size >= 72), grip = active && size >= 72 ? GRIP : 0;
                    const dim = (room: number) => <UnseenStretches id={item.id} parts={dimmed} word={word} room={labelled ? room + grip : grip} />;
                    const plain = <>{dim(NAME_ROOM)}<View pointerEvents="none" style={[local.clipBody, active && size >= 96 && local.clipBodySelected]}>{pictured || !mediaId || size < 96 ? null : clipThumb?.(mediaId)}
                        {covered ? null : <View style={[local.clipText, dimmed.some(({ left }) => left < NAME_ROOM) && { maxWidth: NAME_ROOM - PADDING }]}><Text style={styles.clipTitle} numberOfLines={1}>{name}</Text><Text style={styles.clipMeta} numberOfLines={1}>{formatTimecode(item.len, timeline.fps)}</Text></View>}</View></>;
                    const over = covered || size < 72 ? dim(0) : <>{dim(LENGTH_ROOM)}<View pointerEvents="none" style={[local.clipBody, active && local.clipBodySelected]}><Text testID={`length-${item.id}`} style={local.length} numberOfLines={1}
                        maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>{'clock' in length ? length.clock : t('editorCore.rulerSeconds', { value1: formatNumber(length.seconds, 1) })}</Text></View></>;
                    return <Animated.View key={item.id} testID={`clip-${item.id}`} style={[styles.clip, styles[`${track.kind}Clip`], position(item, ppf), active && styles.clipSelected, lifted.includes(item.id) && carried]}
                        hitSlop={{ left: Math.max(0, (44 - size) / 2), right: Math.max(0, (44 - size) / 2) }} accessible accessibilityRole="button"
                        accessibilityLabel={rawText([t('editorCore.clipLabel', { name, track: editorTrackLabel(track), start: formatTimecode(item.start, timeline.fps), duration: formatTimecode(item.len, timeline.fps) }), note].filter(Boolean).join('. '))}
                        accessibilityState={{ selected: active }} onAccessibilityTap={() => onSelect(selection)}
                        accessibilityActions={track.locked ? [] : [{ name: 'moveEarlier', label: t('editorCore.moveEarlier') }, { name: 'moveLater', label: t('editorCore.moveLater') }]}
                        onAccessibilityAction={event => { if (['moveEarlier', 'moveLater'].includes(event.nativeEvent.actionName)) touch.current.nudge(selection, event.nativeEvent.actionName === 'moveLater' ? 1 : -1); }}
                        onStartShouldSetResponder={() => true} onResponderGrant={event => touch.current.begin(event, selection, row, CLIP_TOP)} onResponderMove={event => touch.current.move(event)} onResponderRelease={event => touch.current.release(event)}
                        onResponderTerminationRequest={() => !touch.current.active()} onResponderTerminate={() => touch.current.cancel()}>
                        {pictured ? clipStrip(mediaId, stripTiles(item as Clip, timeline.media[mediaId], ppf, size, timeline.fps, shown), { plain, over }) : plain}
                        {track.kind === 'audio' && waveforms[item.id]?.length ? <Waveform id={item.id} peaks={waveforms[item.id]} start={item.start * ppf} width={size - 4} tall={30} shown={shown} /> : null}
                    </Animated.View>;
                })}
                {rows[row].sound ? (items as Clip[]).filter(item => showsOwnSound(timeline, item, waveforms)).map(item => {
                    // The sound belongs to the picture above it: a touch here picks or moves the two together. Screen readers already have the picture.
                    const selection: Selection = { track: 'video', id: item.id }, width = Math.max(8, item.len * ppf - 2), peaks = waveforms[item.id];
                    return <Animated.View key={`${item.id}-sound`} testID={`sound-${item.id}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                        style={[styles.clip, styles.audioClip, position(item, ppf), local.sound, selections.some(s => s.track === 'video' && s.id === item.id) && styles.clipSelected, track.muted && local.soundMuted, lifted.includes(item.id) && carried]}
                        onStartShouldSetResponder={() => true} onResponderGrant={event => touch.current.begin(event, selection, row, SOUND_TOP)} onResponderMove={event => touch.current.move(event)} onResponderRelease={event => touch.current.release(event)}
                        onResponderTerminationRequest={() => !touch.current.active()} onResponderTerminate={() => touch.current.cancel()}>
                        {peaks ? <Waveform id={item.id} peaks={peaks} start={item.start * ppf} width={width - 4} tall={22} shown={shown} style={local.waveformSound} /> : <View style={local.soundLine} />}
                    </Animated.View>;
                }) : null}
                {items.map(item => {
                    const selection: Selection = { track: track.kind, id: item.id };
                    if (!selections.some(s => s.track === track.kind && s.id === item.id) || track.locked || !canTrim(item) || lifted.includes(item.id)) return null;
                    const name = track.kind === 'text' ? (item as TextClip).text : timeline.media[(item as Clip).mediaId ?? '']?.name || item.id;
                    const body = Math.max(8, item.len * ppf - 2), handleWidth = trimHandleWidth(body);
                    return (['in', 'out'] as const).map(edge => <View key={`${item.id}-${edge}`} testID={`trim-${item.id}-${edge}`}
                        style={[local.handle, { width: handleWidth, left: item.start * ppf + (edge === 'in' ? 0 : body - handleWidth), alignItems: edge === 'in' ? 'flex-start' : 'flex-end' }]}
                        accessibilityRole="adjustable" accessibilityLabel={rawText(edge === 'in' ? t('editorCore.trimStart', { name }) : t('editorCore.trimEnd', { name }))}
                        // A film clip closes up when its start is trimmed, so its place never changes: say where in its file it starts.
                        accessibilityValue={{ text: formatTimecode(edge === 'out' ? item.start + item.len : centred && track.id === mainTrackId(timeline) ? (item as Clip).in ?? 0 : item.start, timeline.fps) }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                        onAccessibilityAction={event => touch.current.trim(selection, edge, event.nativeEvent.actionName === 'increment' ? 1 : -1)}
                        onStartShouldSetResponder={() => true} onResponderGrant={event => touch.current.begin(event, selection, row, CLIP_TOP, edge)} onResponderMove={event => touch.current.move(event)} onResponderRelease={event => touch.current.release(event)}
                        onResponderTerminationRequest={() => false} onResponderTerminate={() => touch.current.cancel()}><View pointerEvents="none" testID={`grip-${item.id}-${edge}`} style={[local.grip, edge === 'in' ? local.gripIn : local.gripOut, { width: Math.min(GRIP, handleWidth) }]}><View style={local.gripLine} /></View></View>);
                })}
            </View>;
        })}
    </>;
});

export function EditorTimeline({ timeline, selections, ppf, total, frame, playing, snap, ripple, analysisMarks = NO_MARKS, clipRanges = NO_RANGES, onSeek, onSelect, onApply, onViewport, onGestureActive, onTrackPress, onToggleTrackMute, onAddToTrack,
    clipThumb, clipStrip, waveforms = NO_WAVEFORMS, unseen = ALL_SEEN, centred = false, onNewLayer, rowsScroll }: Props) {
    const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
    const gesture = useRef<Gesture | null>(null);
    const sentActive = useRef(false), gestureCallback = useRef(onGestureActive); gestureCallback.current = onGestureActive;
    const sendActive = (active: boolean) => { if (sentActive.current !== active) { sentActive.current = active; gestureCallback.current?.(active); } };
    const scrub = useRef<{ x: number; page: number } | null>(null);
    const scrollX = useRef(0);
    // A finger scrolls the timeline natively. A mouse drag (iPhone Mirroring, an iPad pointer) does not, so it is followed here.
    const pan = useRef<{ x: number; frame: number; on: boolean } | null>(null);
    // Only a finger-driven scroll moves the playhead; our own scrollTo must not seek back.
    const dragging = useRef(false);
    const [viewport, setViewport] = useState(0);
    const [scrollEnabled, setScrollEnabled] = useState(true);
    // Which screenful the scroller is on, so a long clip draws only the pictures near it.
    const [page, setPage] = useState(0);
    const [ghost, setGhost] = useState<Timeline | null>(null);
    // A trimmed clip changes size under the finger; a moved clip follows it, over a ghost of where it would land.
    const [trimmed, setTrimmed] = useState<Timeline | null>(null);
    const [lifted, setLifted] = useState(NOTHING_LIFTED);
    const [finger] = useState(() => new Animated.ValueXY());
    const drawn = trimmed ?? timeline, rows = useMemo(() => timelineRows(drawn, waveforms), [drawn, waveforms]), below = rowsHeight(rows);
    const landsBelow = !!ghost && ghost.tracks.some(track => landingTop(timeline, rows, ghost, track.id) >= below), height = RULER + below + (landsBelow ? TRACK_ROW : 0);
    const reducedMotion = useReducedMotion();
    // Simple view ends where the last frame meets the playhead, so a drag cannot run on past the footage.
    const width = centred ? Math.max(0, total - 1) * ppf + viewport : Math.max(viewport, (total + 150) * ppf);
    const analysisHint = analysisMarks.length ? [t('editorScenes.timelineHint', { value1: analysisMarks.length }), ...analysisMarks.map(mark =>
        t(mark.kind === 'hard' ? 'editorScenes.hardMark' : 'editorScenes.possibleMark', { value1: formatTimecode(mark.frame, timeline.fps) }))].join(' ') : undefined;
    const describeClipRange = (range: ClipRangeBand, start = range.startFrame, end = range.endFrame) => t('editorClips.timelineRange', {
        rank: range.rank, start: formatTimecode(start, timeline.fps), end: formatTimecode(end, timeline.fps),
        selected: range.selected ? t('editorClips.timelineSelected') : t('editorClips.timelineNotSelected'),
    });
    const clipRangeHint = clipRanges.length ? [plural('editorClips.timelineSummary', clipRanges.length), ...clipRanges.map(range => describeClipRange(range))].join(' ') : undefined;
    const rulerHint = [analysisHint, clipRangeHint].filter(Boolean).join(' ') || undefined;
    const edgeTimer = useRef<ReturnType<typeof setInterval> | null>(null);
    const stopEdge = () => { if (edgeTimer.current) clearInterval(edgeTimer.current); edgeTimer.current = null; };
    useEffect(() => () => { if (gesture.current?.timer) clearTimeout(gesture.current.timer); stopEdge(); sendActive(false); }, []);
    // A new row, or the row of the clip just picked or moved, comes into view: only two or three rows fit on a phone.
    // Only those changes count, so an edit or a sound that has just been read does not pull the rows away from the person.
    const picked = selections.length === 1 ? clipAt(timeline, selections[0]) : undefined, place = picked && `${picked.id} ${picked.trackId}`;
    const seen = useRef<{ tracks: readonly EditorTrack[]; place?: string }>({ tracks: timeline.tracks });
    useEffect(() => {
        const before = seen.current; seen.current = { tracks: timeline.tracks, place };
        const fresh = timeline.tracks.find(track => !before.tracks.some(known => known.id === track.id))?.id;
        const target = fresh ?? (place !== before.place ? picked?.trackId : undefined), row = rows[timeline.tracks.findIndex(track => track.id === target)];
        if (!rowsScroll || !row || gesture.current) return;
        const to = revealOffset(RULER + row.top, RULER + row.top + row.height, rowsScroll.y(), rowsScroll.height());
        if (to !== null) rowsScroll.to(to, !reducedMotion);
    }, [timeline.tracks, place]);
    const showFrame = () => {
        if (!centred || dragging.current || viewport <= 0) return;
        scrollX.current = frame * ppf;
        scroller.current?.scrollTo({ x: frame * ppf, animated: false });
    };
    useEffect(showFrame, [centred, frame, ppf, viewport]);
    useEffect(() => {
        if (centred) return;
        const x = frame * ppf;
        if (playing && viewport > 0 && (x < scrollX.current + viewport * 0.15 || x > scrollX.current + viewport * 0.85)) {
            scroller.current?.scrollTo({ x: Math.max(0, x - 0.35 * viewport), animated: !reducedMotion });
        }
    }, [centred, frame, playing, ppf, reducedMotion, viewport]);
    const cancel = () => {
        if (gesture.current?.timer) clearTimeout(gesture.current.timer);
        stopEdge(); gesture.current = null; pan.current = null; setGhost(null); setTrimmed(null); setLifted(NOTHING_LIFTED); setScrollEnabled(true); sendActive(false);
    };
    const panStart = (event: GestureResponderEvent) => { pan.current = centred ? { x: event.nativeEvent.pageX, frame, on: false } : null; };
    const panMove = (event: GestureResponderEvent) => {
        const p = pan.current, x = event.nativeEvent.pageX;
        if (!p) return;
        if (!p.on) { if (Math.abs(x - p.x) >= PAN_SLOP) pan.current = { ...p, x, on: true }; return; }
        // The footage follows the finger under a playhead that stands still, so dragging left goes forward.
        seek(Math.round(p.frame - (x - p.x) / ppf));
    };
    const panEnd = () => { const panned = !!pan.current?.on; pan.current = null; return panned; };
    const begin = (event: GestureResponderEvent, selection: Selection, row: number, top: number, edge?: 'in' | 'out') => {
        cancel();
        const { pageX, pageY, locationY } = event.nativeEvent;
        const g: Gesture = { selection, timeline, selections, edge, x: pageX, y: pageY, top: rows[row].top + top + locationY, active: !!edge, abandoned: false, snapped: false,
            rowsAt: rowsScroll?.y() ?? 0, dx: 0, dy: 0, locked: !!timeline.tracks[row].locked };
        // A locked clip cannot move, so its rows still scroll under the finger.
        gesture.current = g; if (!g.locked) sendActive(true);
        if (!edge) panStart(event);
        if (edge) { setScrollEnabled(false); return; }
        if (!g.locked) g.timer = setTimeout(() => { if (gesture.current === g && !g.abandoned) lift(g); }, 300);
    };
    const lift = (g: Gesture) => {
        if (g.timer) clearTimeout(g.timer);
        g.active = true; setScrollEnabled(false); void playSelection();
        finger.setValue({ x: 0, y: 0 }); setLifted(movingSelections(g.selections, g.selection).map(({ id }) => id));
        if (!g.selections.some(s => s.track === g.selection.track && s.id === g.selection.id)) onSelect(g.selection);
    };
    const move = (event: GestureResponderEvent) => {
        const g = gesture.current;
        if (!g) return;
        g.dx = event.nativeEvent.pageX - g.x; g.dy = event.nativeEvent.pageY - g.y;
        if (!g.active && !g.abandoned && Math.hypot(g.dx, g.dy) > 8) {
            // Up or down can only mean another row, so the clip comes along at once. Sideways moves the footage, unless the clip was held first.
            if (!g.locked && Math.abs(g.dy) > Math.abs(g.dx)) lift(g);
            else { g.abandoned = true; if (g.timer) clearTimeout(g.timer); }
        }
        if (g.active) { follow(g); scrollAtEdge(g); } else if (g.abandoned) panMove(event);
    };
    /** While a clip is held at the top or bottom edge, the rows scroll under it. */
    const scrollAtEdge = (g: Gesture) => {
        // A trembling finger is not a drag, and several clips held at once keep their rows.
        const step = () => !rowsScroll || g.edge || Math.abs(g.dy) < STILL || movingSelections(g.selections, g.selection).length > 1 ? 0 : edgeStep(RULER + g.top + g.dy - g.rowsAt, rowsScroll.height(), g.dy);
        if (!step()) { stopEdge(); return; }
        edgeTimer.current ??= setInterval(() => {
            const by = step();
            if (!rowsScroll || !by || gesture.current !== g) { stopEdge(); return; }
            const to = Math.max(0, Math.min(tall.current - rowsScroll.height(), rowsScroll.y() + by));
            if (to === rowsScroll.y()) return;
            rowsScroll.to(to, false); latestFollow.current(g);
        }, EDGE_TICK_MS);
    };
    const follow = (g: Gesture) => {
        const dx = g.dx, dy = g.dy + (rowsScroll?.y() ?? 0) - g.rowsAt;
        const delta = Math.round(dx / ppf);
        const item = clipAt(g.timeline, g.selection)!;
        if (g.edge) {
            const pulled = delta ? pullTrimHandle(g.timeline, g.selection, g.edge, delta, snap, frame, ripple ?? 'none', centred) : null;
            g.preview = pulled?.preview; g.saved = pulled?.saved;
        } else {
            // Several clips held at once keep their rows, so they only follow the finger along the time.
            finger.setValue({ x: dx, y: movingSelections(g.selections, g.selection).length > 1 ? 0 : dy });
            // Back where it was picked up: nothing to snap, and nothing to save.
            g.preview = Math.hypot(dx, dy) < STILL ? undefined : dropItems(g.timeline, g.selections, g.selection, delta, rowAt(rows, g.top + dy), snap, frame);
            g.saved = g.preview;
        }
        const excluded = g.edge ? [item.id] : movingSelections(g.selections, g.selection).map(s => s.id);
        const at = g.edge === 'out' ? item.start + item.len + delta : item.start + delta;
        const candidate = snapTo(g.timeline, excluded, at, g.edge ? 0 : item.len, frame);
        const result = g.preview && clipAt(g.preview, g.selection);
        const appliedEdge = result ? result.start + (g.edge === 'out' ? result.len : 0) : null;
        const snapped = snap && candidate.snapped && appliedEdge === candidate.at;
        if (snapped && !g.snapped) void playSelection();
        g.snapped = snapped;
        (g.edge ? setTrimmed : setGhost)(g.preview ?? null);
    };
    // The rows can grow while a clip is held, and a tick outlives the drawing it started in.
    const tall = useRef(height), latestFollow = useRef(follow); tall.current = height; latestFollow.current = follow;
    const release = (event: GestureResponderEvent) => {
        move(event);
        const g = gesture.current;
        const before = g && clipAt(g.timeline, g.selection), after = g?.saved && clipAt(g.saved, g.selection);
        // A clip let go where it was is not an edit, so it leaves nothing to undo.
        if (g?.active && g.saved && (g.edge || after?.start !== before?.start || after?.trackId !== before?.trackId)) onApply(g.saved);
        else if (g && !g.active && !g.abandoned && Math.hypot(event.nativeEvent.pageX - g.x, event.nativeEvent.pageY - g.y) < 8) onSelect(g.selection);
        cancel();
    };
    const commit = (next: Timeline | null) => { if (next) onApply(next); };
    const nudge = (selection: Selection, seconds: number) => {
        const moved = moveItems(timeline, selections, selection, seconds * timeline.fps, undefined, snap, frame);
        if (moved && clipAt(moved, selection)?.start !== clipAt(timeline, selection)?.start) onApply(moved);
        // No room beside the next clip: trade places with it.
        else if (movingSelections(selections, selection).length === 1) commit(moveClip(timeline, selection, seconds > 0 ? 1 : -1));
    };
    const seek = (value: number) => onSeek(Math.max(0, Math.min(Math.max(0, total - 1), value)));
    const addTo = (track: EditorTrack) => { if (!onAddToTrack || track.locked || track.kind === 'text') return false; onAddToTrack(track.kind, track.id); return true; };
    const latest: Touch = { begin, move, release, cancel, seek, addTo, panStart, panMove, panEnd, active: () => !!gesture.current?.active,
        nudge, trim: (selection, edge, frames) => commit(pullTrimHandle(timeline, selection, edge, frames, false, frame, ripple ?? 'none', centred)?.saved ?? null) };
    const touch = useRef(latest); touch.current = latest;
    const { fps } = timeline, tickSeconds = ppf < 1 ? 5 : 1;
    const ticks = Math.floor(width / (fps * ppf * tickSeconds));
    const rulerTicks = useMemo(() => Array.from({ length: ticks + 1 }, (_, index) => {
        const seconds = index * tickSeconds;
        return <View key={index} style={[local.tick, { left: seconds * fps * ppf }]}>{seconds % 5 === 0 ? <Text testID={`timeline-ruler-label-${seconds}`} style={styles.rulerText} accessible={false} accessibilityElementsHidden importantForAccessibility="no">{t('editorCore.rulerSeconds', { value1: seconds })}</Text> : null}</View>;
    }), [ticks, tickSeconds, fps, ppf]);
    const headers = (
        <View style={[local.headers, centred && local.headersCompact]}>
            <View style={[local.ruler, centred && local.newLayerRow]}>{centred && onNewLayer ? <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.newLayer')} onPress={onNewLayer}
                hitSlop={8} style={({ pressed }) => [local.newLayer, pressed && local.addButtonPressed]}><Icon name="squares" size={16} tint={colors.text} /><Icon name="plus" size={16} tint={colors.text} /></Pressable> : null}</View>
            {timeline.tracks.map((track, row) => <View key={track.id} style={{ height: rows[row].height }}><View style={local.header}>
                {track.kind !== 'text' ? <Pressable onLongPress={centred && onTrackPress ? () => onTrackPress(track.id) : undefined} accessibilityRole="button"
                    accessibilityActions={centred && onTrackPress ? [{ name: 'longpress', label: t('editor.removetrack') }] : undefined}
                    onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'longpress') onTrackPress?.(track.id); }} accessibilityLabel={t(track.muted ? 'editorParity.unmuteTrack' : 'editorParity.muteTrack', { name: editorTrackLabel(track) })} accessibilityState={{ checked: track.muted }} onPress={() => onToggleTrackMute?.(track.id)} disabled={!onToggleTrackMute} style={[local.muteButton, track.muted && local.muted]}><Icon name="speaker" size={16} tint={track.muted ? colors.muted : colors.text} /></Pressable>
                    : centred && onTrackPress ? <Pressable testID={`track-header-${track.id}`} style={[local.kindIcon, local.kindButton]} hitSlop={{ left: 10, right: 10 }} onPress={() => onTrackPress(track.id)}
                    accessibilityRole="button" accessibilityLabel={editorTrackLabel(track)} accessibilityHint={t('editor.trackhint')}><Icon name="textSize" size={16} /></Pressable>
                    : <View style={local.kindIcon}><Icon name="textSize" size={16} /></View>}
                {centred ? null : <Pressable testID={`track-header-${track.id}`} style={local.headerCopy} disabled={!onTrackPress} onPress={() => onTrackPress?.(track.id)} accessibilityRole="button" accessibilityLabel={editorTrackLabel(track)} accessibilityHint={onTrackPress ? t('editor.trackhint') : undefined}><Text style={styles.trackLabel} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>{editorTrackLabel(track)}</Text><Text testID={`track-state-${track.id}`} style={styles.trackState} numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}>{[
                    track.locked ? t('editor.lOCK') : '', track.muted ? t('editor.mUTE') : '', track.hidden ? t('editor.hIDE') : '',
                ].map(value => value.trim()).filter(Boolean).join(' · ')}</Text></Pressable>}
                {onAddToTrack ? <Pressable testID={`track-add-${track.kind}-${track.id}`} accessibilityRole="button" disabled={track.locked}
                    accessibilityLabel={t('editor.addtotimeline', { value1: editorTrackLabel(track) })}
                    onPress={() => onAddToTrack(track.kind, track.id)} style={({ pressed }) => [local.addButton, track.locked && local.addButtonDisabled, pressed && local.addButtonPressed]}>
                    {centred ? <View style={local.addDot}><Icon name="plus" size={16} tint={colors.accentInk} /></View> : <Icon name="plus" size={20} tint={colors.accent} />}
                </Pressable> : null}
                </View>{rows[row].sound ? <View style={local.soundHeader} pointerEvents="none"><Icon name="waveform" size={16} tint={track.muted ? colors.muted : colors.text} /></View> : null}
            </View>)}
        </View>
    );
    return <View style={local.container}>
        {headers}
        <View style={[local.scroller, centred && { height }]}>
        <ScrollView ref={scroller} testID="timeline-scroller" horizontal scrollEnabled={scrollEnabled} style={local.scroller} showsHorizontalScrollIndicator={!centred}
            contentContainerStyle={{ width, flexDirection: 'row', direction: 'ltr' }}
            onScrollBeginDrag={() => { dragging.current = centred; pan.current = null; }} onScrollEndDrag={() => { dragging.current = false; }}
            onMomentumScrollBegin={() => { dragging.current = centred; }} onMomentumScrollEnd={() => { dragging.current = false; }}
            onLayout={event => { const size = event.nativeEvent.layout.width; setViewport(size); onViewport(size); }}
            // iOS pulls the scroller back while the project is empty, so clips that return line up with the time again.
            onContentSizeChange={showFrame}
            onScroll={event => { scrollX.current = event.nativeEvent.contentOffset.x; if (viewport > 0) setPage(Math.max(0, Math.floor(scrollX.current / viewport))); if (dragging.current) seek(Math.round(scrollX.current / ppf)); }} scrollEventThrottle={16}>
            <View style={{ width, direction: 'ltr' }}>
                <View testID="timeline-ruler" style={local.ruler} accessibilityRole="adjustable" accessibilityLabel={t('editor.playheadtimecode')}
                    accessibilityHint={rulerHint}
                    accessibilityValue={{ text: formatTimecode(frame, timeline.fps) }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                    onAccessibilityAction={event => seek(frame + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}
                    onStartShouldSetResponder={() => true} onResponderGrant={event => {
                        scrub.current = { x: event.nativeEvent.locationX, page: event.nativeEvent.pageX };
                        if (centred) { panStart(event); return; }
                        setScrollEnabled(false);
                        seek(frameAtX(scrub.current.x, ppf, total));
                    }} onResponderMove={event => { if (centred) panMove(event); else if (scrub.current) seek(frameAtX(scrub.current.x + event.nativeEvent.pageX - scrub.current.page, ppf, total)); }}
                    onResponderTerminationRequest={() => centred} onResponderRelease={event => {
                        const tap = scrub.current, panned = panEnd();
                        if (centred && tap && !panned && Math.abs(event.nativeEvent.pageX - tap.page) < 8) seek(frameAtX(tap.x, ppf, total));
                        scrub.current = null; setScrollEnabled(true);
                    }} onResponderTerminate={() => { scrub.current = null; panEnd(); setScrollEnabled(true); }}>
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                        {rulerTicks}
                    </View>
                    {timeline.markers.map(marker => <View key={marker.id} accessibilityRole="button" accessibilityLabel={rawText(t('editor.goto', { value1: marker.label }))}
                        onAccessibilityTap={() => seek(marker.frame)} onStartShouldSetResponder={() => true} onResponderRelease={() => seek(marker.frame)}
                        style={[local.marker, { left: marker.frame * ppf }]} hitSlop={18} />)}
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                        {analysisMarks.map(mark => <View key={`${mark.kind}-${mark.frame}`} testID={`analysis-mark-${mark.frame}`}
                            accessible accessibilityLabel={rawText(t(mark.kind === 'hard' ? 'editorScenes.hardMark' : 'editorScenes.possibleMark',
                                { value1: formatTimecode(mark.frame, timeline.fps) }))}
                            style={[local.analysisMark, mark.kind === 'possible' && local.analysisPossible, !mark.selected && local.analysisUnticked,
                                { left: mark.frame * ppf }]} />)}
                    </View>
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                        {clipRanges.map(range => {
                            const start = Math.max(0, range.startFrame), end = Math.max(start + 1, range.endFrame);
                            return <View key={range.id} testID={`clip-range-${range.id}`} accessible accessibilityRole="text"
                                accessibilityLabel={rawText(describeClipRange(range, start, end))}
                                accessibilityState={{ selected: range.selected }} style={[local.clipRange, range.selected ? local.clipRangeSelected : local.clipRangeUnselected,
                                    { left: start * ppf, width: Math.max(8, (end - start) * ppf) }]}>
                                <View testID={`clip-range-${range.id}-start`} style={[local.clipRangeCap, local.clipRangeCapStart]} />
                                <View style={local.clipRangeRankRow}>{range.selected ? <Icon name="check" size={16} tint={colors.accent} /> : null}<Text testID={`clip-range-${range.id}-rank`} numberOfLines={1} style={local.clipRangeRank}>{`${range.rank}`}</Text></View>
                                <View testID={`clip-range-${range.id}-end`} style={[local.clipRangeCap, local.clipRangeCapEnd]} />
                            </View>;
                        })}
                    </View>
                </View>
                <TimelineLanes timeline={drawn} rows={rows} lifted={lifted} finger={finger} selections={selections} ppf={ppf} total={total} centred={centred} viewport={viewport} page={page} clipThumb={clipThumb} clipStrip={clipStrip} waveforms={waveforms} unseen={unseen} onSelect={onSelect} touch={touch} />
                {ghost ? <View pointerEvents="none" testID="timeline-ghost" style={StyleSheet.absoluteFill}>{ghost.tracks.flatMap(track => ghost[track.kind].filter(item => item.trackId === track.id && item !== clipAt(timeline, { track: track.kind, id: item.id })).map(item => <View key={`${track.id}-${item.id}`} style={[styles.clip, styles[`${track.kind}Clip`], position(item, ppf), local.ghost, { top: RULER + landingTop(timeline, rows, ghost, track.id) + CLIP_TOP }]} />))}</View> : null}
                {centred ? null : <View pointerEvents="none" testID="timeline-playhead" style={[local.playhead, { left: frame * ppf, height }]} />}
            </View>
        </ScrollView>
        {centred ? <View pointerEvents="none" testID="timeline-playhead" style={[local.playhead, { left: 0, height }]} /> : null}
        </View>
    </View>;
}
const local = StyleSheet.create({
    clipBody: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }, clipBodySelected: { paddingLeft: GRIP }, clipText: { flexShrink: 1 },
    waveform: { position: 'absolute', left: 2, right: 2, top: 5, bottom: 5, justifyContent: 'center', opacity: .45, overflow: 'hidden' },
    waveformSound: { top: 1, bottom: 1, opacity: .8 }, sound: { top: SOUND_TOP, height: SOUND_HEIGHT, minHeight: SOUND_HEIGHT }, soundMuted: { opacity: .4 },
    soundLine: { height: 2, borderRadius: 1, opacity: .45, backgroundColor: colors.text }, soundHeader: { height: SOUND_ROW, paddingLeft: 7, justifyContent: 'center' }, liftedRow: { zIndex: 2 },
    waveformBar: { position: 'absolute', width: 3, borderRadius: 1, backgroundColor: colors.text },
    container: { flexDirection: 'row', direction: 'ltr' }, headers: { width: 116 }, headersCompact: { width: LEAD, paddingEnd: 4 }, newLayerRow: { alignItems: 'flex-end', justifyContent: 'center' },
    newLayer: { height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, marginEnd: 4, borderRadius: 14, backgroundColor: colors.surface },
    addDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent }, emptyCompact: { flexShrink: 1, marginStart: 12, textTransform: 'none', letterSpacing: 0 }, header: { height: TRACK_ROW, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2, gap: 1 }, headerCopy: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' }, muteButton: { width: 24, minHeight: 44, alignItems: 'center', justifyContent: 'center' }, kindIcon: { width: 24, alignItems: 'center' }, kindButton: { minHeight: 44, justifyContent: 'center' }, muted: { opacity: .55 },
    addButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 }, addButtonDisabled: { opacity: .35 }, addButtonPressed: { backgroundColor: colors.accentSoft },
    scroller: { flex: 1 }, ruler: { height: 32 }, row: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    tick: { position: 'absolute', top: 0, height: 32, borderLeftWidth: 1, borderColor: colors.border, paddingLeft: 3 },
    marker: { position: 'absolute', top: 22, width: 8, height: 8, backgroundColor: colors.accent, transform: [{ rotate: '45deg' }] },
    analysisMark: { position: 'absolute', top: 8, width: 3, height: 22, borderRadius: 2, backgroundColor: colors.accent },
    analysisPossible: { width: 7, height: 7, top: 18, borderRadius: 4, borderWidth: 2, borderColor: colors.accent, backgroundColor: colors.background },
    analysisUnticked: { opacity: 0.45 },
    clipRange: { position: 'absolute', top: 5, height: 22, minWidth: 8, borderColor: colors.accent, backgroundColor: colors.accentSoft, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
    clipRangeSelected: { borderWidth: 2, borderStyle: 'solid' }, clipRangeUnselected: { borderWidth: 1, borderStyle: 'dashed' },
    clipRangeCap: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.accent },
    clipRangeCapStart: { left: 0 }, clipRangeCapEnd: { right: 0 }, clipRangeRankRow: { flexDirection: 'row', alignItems: 'center', gap: 2 }, clipRangeRank: { color: colors.accent, fontSize: 12, fontWeight: '700', lineHeight: 14 },
    playhead: { position: 'absolute', top: 0, width: 2, backgroundColor: colors.accent }, ghost: { opacity: 0.6, borderColor: colors.accent, borderWidth: 2 },
    handle: { position: 'absolute', height: 44, top: 6, zIndex: 2, alignItems: 'center', justifyContent: 'center' }, grip: { height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    gripIn: { borderTopLeftRadius: 6, borderBottomLeftRadius: 6 }, gripOut: { borderTopRightRadius: 6, borderBottomRightRadius: 6 },
    gripLine: { width: 2, height: 16, borderRadius: 1, backgroundColor: colors.accentInk },
    length: { color: '#ffffff', fontSize: 12, fontWeight: '600', paddingHorizontal: 5, borderRadius: 4, overflow: 'hidden', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
});
