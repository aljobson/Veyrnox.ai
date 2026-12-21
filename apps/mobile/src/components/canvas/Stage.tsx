import { t } from '../../lib/i18n';
import { Canvas, Path, Points } from '@shopify/react-native-skia';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, PanResponder, StyleSheet, type GestureResponderEvent } from 'react-native';
import { fit, pinch, type Board, type Tile, type Viewport } from '../../lib/canvasV2';
import { Preview } from './Preview';
import { Key, mint, ui } from './Controls';

type Props = {
    b: Board;
    v: Viewport;
    w: number;
    h: number;
    active?: string;
    selected?: string;
    pan: (v: Viewport) => void;
    move: (id: string, x: number, y: number) => void;
    select: (n?: Tile) => void;
    play: (n: Tile) => void;
};
function touches(e: GestureResponderEvent) {
    const [a, b] = e.nativeEvent.touches;
    if (!b) return { x: a.pageX, y: a.pageY, d: 0 };
    return {
        x: (a.pageX + b.pageX) / 2,
        y: (a.pageY + b.pageY) / 2,
        d: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY),
    };
}
export function Stage(props: Props) {
    const { b, v, w, h, active, selected, select, play } = props;
    const latest = useRef(props);
    useLayoutEffect(() => {
        latest.current = props;
    }, [props]);
    const box = useRef<React.ComponentRef<typeof View>>(null),
        offset = useRef({ x: 0, y: 0 });
    const handle = useRef<Tile | undefined>(undefined);
    const [drag, setDrag] = useState<Tile>();
    const [responder] = useState(() => stageResponder(latest, handle, offset, setDrag));
    const tapped = useRef(0);
    const dots = useMemo(
        () =>
            Array.from({ length: Math.ceil(w / 16) + 2 }, (_, i) =>
                Array.from({ length: Math.ceil(h / 16) + 2 }, (_, j) => ({ x: i * 16, y: j * 16 })),
            ).flat(),
        [w, h],
    );
    const cards = b.nodes.map((n) => (drag?.id === n.id ? drag : n));
    const z = v.zoom;
    return (
        <View
            ref={box}
            onLayout={() =>
                box.current?.measureInWindow((x, y) => {
                    offset.current = { x, y };
                })
            }
            style={{ flex: 1, overflow: 'hidden' }}
            {...responder.panHandlers}
        >
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('beatLabs.control.takeClear')}
                onPress={() => {
                    const now = Date.now();
                    select();
                    if (now - tapped.current < 300) props.pan(fit(b.nodes, w, h));
                    tapped.current = now;
                }}
                onPressIn={() => {
                    handle.current = undefined;
                }}
                style={StyleSheet.absoluteFill}
            />
            <Canvas pointerEvents="none" style={StyleSheet.absoluteFill}>
                <Points
                    points={dots}
                    transform={[{ translateX: v.x % 16 }, { translateY: v.y % 16 }]}
                    mode="points"
                    color="#40434C"
                    strokeWidth={2}
                    strokeCap="round"
                />
                {b.edges.map((e) => {
                    const a = cards.find((n) => n.id === e.from),
                        d = cards.find((n) => n.id === e.to);
                    if (!a || !d) return null;
                    const x = v.x + (a.x + 288) * z,
                        y = v.y + (a.y + 126) * z,
                        x2 = v.x + d.x * z,
                        y2 = v.y + (d.y + 126) * z,
                        mid = (x + x2) / 2;
                    return (
                        <Path
                            key={e.id}
                            style="stroke"
                            strokeWidth={1.8}
                            color={selected === a.id || selected === d.id ? mint : '#818997'}
                            path={`M${x} ${y} C${mid} ${y} ${mid} ${y2} ${x2} ${y2}`}
                        />
                    );
                })}
            </Canvas>
            {cards.map((n) => {
                const x = v.x + n.x * z,
                    y = v.y + n.y * z;
                if (x > w || y > h || x + 288 * z < 0 || y + 248 * z < 0) return null;
                const playing = n.id === active;
                return (
                    <View key={n.id} style={{ position: 'absolute', left: x, top: y, width: 288 * z, height: 248 * z }}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={n.title + ' ' + t('canvas.drag')}
                            accessibilityState={{ selected: n.id === selected }}
                            onPressIn={() => {
                                handle.current = n;
                            }}
                            onPress={() => {
                                handle.current = undefined;
                                select(n);
                            }}
                            style={{ height: 44 * z, justifyContent: 'center' }}
                        >
                            <Text
                                adjustsFontSizeToFit
                                numberOfLines={1}
                                style={[ui.text, { fontSize: Math.max(11, 16 * z) }]}
                            >
                                {n.title}
                            </Text>
                        </Pressable>
                        <View
                            style={{
                                height: 166 * z,
                                overflow: 'hidden',
                                borderWidth: 2,
                                borderColor: selected === n.id ? mint : '#34373F',
                                borderRadius: 12,
                                backgroundColor: '#111216',
                                justifyContent: 'center',
                                alignItems: 'center',
                            }}
                        >
                            <Preview key={n.media?.jobId || n.id} node={n} active={playing} />
                            {!playing && (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={t('publishUploads.select') + ' ' + n.title}
                                    onPressIn={() => {
                                        handle.current = undefined;
                                    }}
                                    onPress={() => select(n)}
                                    delayLongPress={300}
                                    onLongPress={() => {
                                        handle.current = n;
                                    }}
                                    style={StyleSheet.absoluteFill}
                                />
                            )}
                            {!playing && n.media && n.media.kind !== 'image' && (
                                <Key
                                    label={t('cinemaBrowse.play') + ' ' + n.title}
                                    compact
                                    icon="play"
                                    onPress={() => play(n)}
                                />
                            )}
                        </View>
                        <Text style={[ui.hint, { fontSize: Math.max(10, 13 * z) }]} numberOfLines={1}>
                            {n.run?.state ??
                                (n.media?.durationSec
                                    ? n.media.durationSec + ' ' + t('canvas.seconds')
                                    : (n.media?.kind ?? n.type))}
                        </Text>
                    </View>
                );
            })}
        </View>
    );
}

function stageResponder(
    latest: React.RefObject<Props>,
    handle: React.RefObject<Tile | undefined>,
    offset: React.RefObject<{ x: number; y: number }>,
    setDrag: (t?: Tile) => void,
) {
    let start: ReturnType<typeof touches>, base: Viewport;
    let moved: Tile | undefined;
    const clear = () => {
        handle.current = undefined;
        moved = undefined;
        setDrag(undefined);
    };
    return PanResponder.create({
        onMoveShouldSetPanResponderCapture: (e, g) => e.nativeEvent.touches.length > 1 || Math.hypot(g.dx, g.dy) > 5,
        onPanResponderGrant: (e) => {
            start = touches(e);
            base = latest.current.v;
        },
        onPanResponderMove: (e) => {
            const p = touches(e);
            if (Boolean(p.d) !== Boolean(start.d)) {
                start = p;
                base = latest.current.v;
                clear();
            }
            const dx = p.x - start.x,
                dy = p.y - start.y;
            const n = handle.current;
            if (n && !p.d) {
                moved = { ...n, x: n.x + dx / base.zoom, y: n.y + dy / base.zoom };
                setDrag(moved);
                return;
            }
            const z = pinch(base, start.x - offset.current.x, start.y - offset.current.y, start.d ? p.d / start.d : 1);
            latest.current.pan({ ...z, x: z.x + dx, y: z.y + dy });
        },
        onPanResponderRelease: () => {
            if (moved) latest.current.move(moved.id, moved.x, moved.y);
            clear();
        },
        onPanResponderTerminate: clear,
    });
}
