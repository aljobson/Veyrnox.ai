import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import type { TextStyle } from 'react-native';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { BODY_MAX_FONT_SCALE } from '../../lib/a11y';
import { captionPresentation, WORD_STYLE } from '../../../../../app/veyrnox/_lib/editorWords.mjs';
import { liveTextWindow, titleWipes } from '../../lib/editorLivePicture';
import { editorTextOverlayStyles, scaledShadow, textLayers } from '../../lib/editorTextPreview';
import type { TextClip, Timeline } from '../../lib/nativeEditorModel';
import { LiveCut } from './EditorTransformLayer';
import { styles } from './fullEditorStyles';
/** Text that is not uncovered yet. It keeps its place in the line, so nothing moves as it appears. */
export const coveredText: TextStyle = { color: 'transparent', textShadowColor: 'transparent', textDecorationLine: 'none' };
const splitRows = (value: string) => value.split('\n');
const captionStyle = { ...styles.previewCaption, position: undefined, bottom: undefined, maxWidth: undefined, fontSize: undefined };
export function CaptionWords({ item, frame, fontReady, canvas }: { canvas?: Canvas; item: TextClip; frame: number; fontReady?(family: string): boolean }) {
    const presentation = captionPresentation(item, frame - item.start) as { text: string; ranges: { from: number; to: number }[]; shown?: number };
    const shown = presentation.shown ?? presentation.text.length;
    if (!shown) return null;
    const layout = editorTextOverlayStyles(item, Platform.OS, { outline: true, customFontReady: !!item.style?.font && !!fontReady?.(item.style.font) });
    const textStyle = layout.text;
    const alignItems = textStyle.textAlign === 'left' ? 'flex-start' : textStyle.textAlign === 'right' ? 'flex-end' : 'center';
    const styled = (line: string, start: number) => {
        const spans = [];
        const visible = Math.max(0, Math.min(line.length, shown - start));
        let cursor = 0;
        for (const range of presentation.ranges) {
            const from = Math.max(0, range.from - start);
            const to = Math.min(line.length, range.to - start);
            if (from >= to) continue;
            if (from > cursor) spans.push(line.slice(cursor, from));
            spans.push(<Text key={from} style={{ color: item.wordStyle?.color || WORD_STYLE.color }}>{line.slice(from, to)}</Text>);
            cursor = to;
        }
        if (cursor < visible) spans.push(line.slice(cursor, visible));
        if (visible < line.length) spans.push(<Text key="covered" style={coveredText}>{line.slice(visible)}</Text>);
        return spans;
    };
    if (canvas) {
        if (!(canvas.height > 0 && canvas.width > 0)) return null;
        // captionPresentation and slice both index UTF-16, including each newline.
        let offset = 0;
        const lines = splitRows(presentation.text).map(line => {
            const result = styled(line, offset);
            offset += line.length + 1;
            return result;
        });
        return <CanvasText item={item} canvas={canvas} frame={frame} style={textStyle} lines={lines}>{presentation.text}</CanvasText>;
    }
    return <View style={[layout.wrapper, { alignItems }]}>
        <Text style={[captionStyle, textStyle]}>{styled(presentation.text, 0)}</Text>
    </View>;
}

export type Canvas = { width: number; height: number };
/** Room for an outline or a shadow around a title that wipes, as a part of its letter size. */
const WIPE_ROOM = .15;
export function CanvasText({ item, canvas, frame, style, children, lines }: {
    item: TextClip; canvas: Canvas; frame?: number; style: TextStyle; children?: string; lines?: React.ReactNode[];
}) {
    const content = splitRows(children ?? '');
    const rows = lines ?? content;
    const store = useContext(LineWidths);
    const fontScale = Math.min(useWindowDimensions().fontScale || 1, BODY_MAX_FONT_SCALE);
    const canvasKey = `${canvas.width}x${canvas.height}@${fontScale}`;
    const {scaled,step,geometry} = geometryFor(item,canvas,style,fontScale);
    const wipes = frame !== undefined && titleWipes(item), [widths, setWidths] = useState<Readonly<Record<number, number>>>({});
    const onWidth = useCallback((row: number, width: number) => setWidths(current => current[row] === width ? current : { ...current, [row]: width }), []);
    const drawn = rows.map((line,index) => !content[index] ? null : <FittedLine key={geometry + ':' + index + ':' + content[index]} store={store} canvasKey={canvasKey} cacheKey={geometry + content[index]} style={scaled} max={canvas.width * .92}
        x={item.x * canvas.width} top={item.y * canvas.height + (index - rows.length / 2) * step} row={index} onWidth={wipes ? onWidth : undefined}>{line}</FittedLine>);
    if (!wipes) return <>{drawn}</>;
    const widest = Math.min(canvas.width * .92, Math.max(0, ...rows.map((_, index) => widths[index] ?? 0)));
    const align = style.textAlign === 'left' ? 0 : style.textAlign === 'right' ? 1 : .5, room = Number(scaled.fontSize) * WIPE_ROOM;
    const block = { left: item.x * canvas.width - align * widest - room, top: item.y * canvas.height - rows.length / 2 * step - room,
        width: widest + room * 2, height: rows.length * step + room * 2 };
    return <LiveCut testID="editor-live-title-cut" window={liveTextWindow(item, frame - item.start, block)} {...canvas}>{drawn}</LiveCut>;
}

function geometryFor(item: TextClip, canvas: Canvas, style: TextStyle, fontScale: number) {
    const size = item.size * canvas.height / 100;
    const scale = size / Number(style.fontSize);
    const step = Number(style.lineHeight ?? Number(style.fontSize) * 1.2) * scale;
    const scaled = { ...style, ...scaledShadow(item, style, scale), fontSize: size, lineHeight: step,
        letterSpacing: Number(style.letterSpacing ?? 0) * scale, paddingHorizontal: 0 };
    // A late layout callback belongs to the old row and cannot resize its replacement.
    const geometry = JSON.stringify([canvas.width, canvas.height, fontScale, scaled, item.x, item.y]);
    // Text scales the line height natively. Match the distance between separate rows.
    return { scaled, step: step * fontScale, geometry };
}

// Scoped to one preview. Warm upcoming starts, including word-only changes within a cue.
type WidthStore = {
    attempt: number;
    get(key: string): number | undefined;
    set(key: string, width: number, canvasKey: string): void;
    hold?(token: string): (measured?: boolean) => void;
    recordSuccess?(): void;
};
const LineWidths = createContext<WidthStore | null>(null);
export const DEFERRED_LAYOUT_TIMEOUT_MS = 1500;
export const CUMULATIVE_LAYOUT_WAIT_BUDGET_MS = 3000;
const CANVAS_WAIT_TOKEN = '__canvas__';

export function PreparedText({ timeline, canvas, frame, fontReady, warmAhead = true, requireCanvas = false, retryKey = 0,
    onPendingChange, onUnavailableChange, onTimeout, children }: {
    timeline: Timeline; canvas: Canvas; frame: number; fontReady?(family: string): boolean; warmAhead?: boolean;
    requireCanvas?: boolean; retryKey?: number;
    onPendingChange?(pending: boolean): void; onUnavailableChange?(unavailable: boolean): void; onTimeout?(): void;
    children: React.ReactNode;
}) {
    const [cache] = useState(() => new Map<string, number>());
    const fontScale = Math.min(useWindowDimensions().fontScale || 1, BODY_MAX_FONT_SCALE);
    const canvasKey = `${canvas.width}x${canvas.height}@${fontScale}`;
    const activeCanvas = useRef(canvasKey);
    const lastRetryKey = useRef(retryKey);
    const callbacks = useRef({ onPendingChange, onUnavailableChange, onTimeout });
    const pending = useRef(new Set<string>());
    const failed = useRef(new Set<string>());
    const episodeStartAt = useRef<number | null>(null);
    const cumulativeWaitMs = useRef(0);
    const degraded = useRef(false);
    const waitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const waitGen = useRef(0);
    const alive = useRef(true);
    const reconciling = useRef(false);
    const lastPending = useRef(false);
    const lastUnavailable = useRef(false);

    const clearWaitTimer = useCallback(() => {
        waitGen.current += 1;
        if (waitTimer.current !== null) {
            clearTimeout(waitTimer.current);
            waitTimer.current = null;
        }
    }, []);

    // Invalidate previous orientation measurements immediately on canvas size change.
    if (activeCanvas.current !== canvasKey) {
        activeCanvas.current = canvasKey;
        cache.clear();
    }
    if (lastRetryKey.current !== retryKey) {
        lastRetryKey.current = retryKey;
        cache.clear();
        degraded.current = false;
        cumulativeWaitMs.current = 0;
        episodeStartAt.current = null;
        pending.current.clear();
        failed.current.clear();
        clearWaitTimer();
    }
    reconciling.current = true;

    const flush = useCallback(() => {
        if (!alive.current) return;
        const nextPending = pending.current.size > 0;
        const nextUnavailable = failed.current.size > 0;
        if (nextUnavailable !== lastUnavailable.current) {
            lastUnavailable.current = nextUnavailable;
            callbacks.current.onUnavailableChange?.(nextUnavailable);
        }
        if (nextPending !== lastPending.current) {
            lastPending.current = nextPending;
            callbacks.current.onPendingChange?.(nextPending);
        }
    }, []);

    const expirePending = useCallback((elapsed: number) => {
        if (!alive.current || pending.current.size === 0) return;
        clearWaitTimer();
        cumulativeWaitMs.current += Math.max(0, elapsed);
        episodeStartAt.current = null;
        degraded.current = true;
        for (const token of pending.current) failed.current.add(token);
        pending.current.clear();
        // Announce unavailable and pause playback BEFORE releasing the pending hold.
        if (!lastUnavailable.current) {
            lastUnavailable.current = true;
            callbacks.current.onUnavailableChange?.(true);
        }
        callbacks.current.onTimeout?.();
        if (lastPending.current) {
            lastPending.current = false;
            callbacks.current.onPendingChange?.(false);
        }
    }, [clearWaitTimer]);

    const scheduleDeadline = useCallback(() => {
        if (!alive.current) return;
        if (pending.current.size === 0) {
            if (episodeStartAt.current !== null) {
                cumulativeWaitMs.current += Math.max(0, Date.now() - episodeStartAt.current);
                episodeStartAt.current = null;
            }
            clearWaitTimer();
            return;
        }
        if (degraded.current) {
            expirePending(0);
            return;
        }
        const now = Date.now();
        if (episodeStartAt.current === null) episodeStartAt.current = now;
        const episodeElapsed = Math.max(0, now - episodeStartAt.current);
        const remaining = Math.min(
            DEFERRED_LAYOUT_TIMEOUT_MS - episodeElapsed,
            CUMULATIVE_LAYOUT_WAIT_BUDGET_MS - (cumulativeWaitMs.current + episodeElapsed),
        );
        if (remaining <= 0) {
            expirePending(episodeElapsed);
            return;
        }
        if (waitTimer.current !== null) return;
        const gen = waitGen.current;
        waitTimer.current = setTimeout(() => {
            if (!alive.current || gen !== waitGen.current) return;
            waitTimer.current = null;
            const elapsed = episodeStartAt.current !== null ? Math.max(0, Date.now() - episodeStartAt.current) : remaining;
            expirePending(elapsed);
        }, remaining);
    }, [clearWaitTimer, expirePending]);

    useLayoutEffect(() => {
        callbacks.current = { onPendingChange, onUnavailableChange, onTimeout };
    });

    useLayoutEffect(() => {
        reconciling.current = false;
        const hasPositiveCanvas = canvas.width > 0 && canvas.height > 0;
        const needCanvas = requireCanvas && !hasPositiveCanvas;
        if (needCanvas) {
            if (!pending.current.has(CANVAS_WAIT_TOKEN) && !failed.current.has(CANVAS_WAIT_TOKEN)) {
                pending.current.add(CANVAS_WAIT_TOKEN);
            }
        } else {
            const hadPendingCanvas = pending.current.delete(CANVAS_WAIT_TOKEN);
            const hadFailedCanvas = failed.current.delete(CANVAS_WAIT_TOKEN);
            if ((hadPendingCanvas || hadFailedCanvas) && hasPositiveCanvas) {
                if (hadFailedCanvas) {
                    degraded.current = false;
                    cumulativeWaitMs.current = 0;
                    episodeStartAt.current = null;
                } else if (pending.current.size === 0) {
                    degraded.current = false;
                    cumulativeWaitMs.current = 0;
                    episodeStartAt.current = null;
                    clearWaitTimer();
                }
            }
        }
        scheduleDeadline();
        flush();
    });

    useLayoutEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            reconciling.current = false;
            clearWaitTimer();
            pending.current.clear();
            failed.current.clear();
            if (lastPending.current) {
                lastPending.current = false;
                callbacks.current.onPendingChange?.(false);
            }
            if (lastUnavailable.current) {
                lastUnavailable.current = false;
                callbacks.current.onUnavailableChange?.(false);
            }
        };
    }, [clearWaitTimer]);

    const store = useMemo<WidthStore>(() => ({
        attempt: retryKey,
        get: (key: string) => cache.get(key),
        set: (key: string, width: number, forCanvas: string) => {
            if (activeCanvas.current !== forCanvas || !(width > 0 && Number.isFinite(width))) return;
            if (!cache.has(key) && cache.size >= 128) cache.delete(cache.keys().next().value!);
            cache.set(key, width);
        },
        recordSuccess: () => {
            degraded.current = false;
            cumulativeWaitMs.current = 0;
        },
        hold: (token: string) => {
            if (!alive.current) return () => {};
            pending.current.add(token);
            failed.current.delete(token);
            if (!reconciling.current) {
                scheduleDeadline();
                flush();
            }
            return (measured = false) => {
                const hadPending = pending.current.delete(token);
                const hadFailed = failed.current.delete(token);
                if (measured) {
                    degraded.current = false;
                    cumulativeWaitMs.current = 0;
                    if (pending.current.size === 0) {
                        episodeStartAt.current = null;
                        clearWaitTimer();
                    }
                }
                if ((hadPending || hadFailed) && !reconciling.current) {
                    scheduleDeadline();
                    flush();
                }
            };
        },
    }), [cache, retryKey, clearWaitTimer, flush, scheduleDeadline]);
    const starts = useMemo(()=>{
        const byFrame = new Map<number,{item:TextClip;value:string}[]>();
        const hidden = new Set(timeline.tracks.filter(track=>track.hidden).map(track=>track.id));
        const add = (start:number,item:TextClip,value:string) => {
            const list=byFrame.get(start) ?? [];
            if (list.length<24) list.push({item,value});
            byFrame.set(start,list);
        };
        for (const item of timeline.text) {
            if (item.trackId && hidden.has(item.trackId)) continue;
            if (item.caption && item.wordStyle?.mode==='word' && item.words?.length) {
                for (const word of item.words) add(item.start+word.start,item,word.text);
            } else add(item.start,item,item.text);
        }
        return byFrame;
    },[timeline.text,timeline.tracks]);
    const upcoming = new Map<string,{line:string;style:TextStyle}>();
    if (warmAhead && canvas.width>0 && canvas.height>0) for (let ahead=1;ahead<=8 && upcoming.size<24;ahead++) {
        for (const {item,value} of starts.get(frame+ahead) ?? []) for (const layer of textLayers(item)) {
            const layout = editorTextOverlayStyles(layer, Platform.OS, {outline:true,customFontReady:!!item.style?.font && !!fontReady?.(item.style.font)});
            const {geometry,scaled}=geometryFor(layer,canvas,layout.text,fontScale);
            for (const line of splitRows(value)) {
                if (upcoming.size >= 24) break;
                if (line && !cache.has(geometry+line)) upcoming.set(geometry+line,{line,style:scaled});
            }
        }
    }
    return <LineWidths.Provider value={store}>
        {children}
        {upcoming.size>0 && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={{position:'absolute',opacity:0,width:0,height:0,overflow:'hidden'}}>
            {[...upcoming].map(([key,{line,style}])=><View key={key} style={{flexDirection:'row',width:Number(style.fontSize)*2048}}>
                <Text numberOfLines={1} maxFontSizeMultiplier={BODY_MAX_FONT_SCALE} style={[style,{flexShrink:0}]} onLayout={({nativeEvent:{layout:{width}}})=>{
                    store.set(key, width, canvasKey);
                }}>{line}</Text>
            </View>)}
        </View>}
    </LineWidths.Provider>;
}

// On Fabric, offsetWidth reads the shaped, untransformed box synchronously.
// If layout is deferred, hold visibility and playback until the real width arrives.
function FittedLine({ store, canvasKey, cacheKey, style, max, x, top, row, onWidth, children }: {
    store: WidthStore | null; canvasKey: string; cacheKey: string;
    style: TextStyle; max: number; x: number; top: number; row: number; onWidth?(row: number, width: number): void; children: React.ReactNode;
}) {
    const token = useId();
    const text = useRef<ComponentRef<typeof Text>>(null);
    const mounted = useRef(true);
    const measured = useRef(false);
    const [width, setWidth] = useState(() => store?.get(cacheKey) ?? 0);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useLayoutEffect(() => {
        if (width > 0) return;
        const node = text.current;
        if (node && 'offsetWidth' in node) {
            const syncWidth = node.offsetWidth;
            if (typeof syncWidth === 'number' && Number.isFinite(syncWidth) && syncWidth > 0) {
                // offsetWidth is rounded to the nearest point.
                measured.current = true;
                store?.recordSuccess?.();
                setWidth(syncWidth + .5);
                return;
            }
        }
        measured.current = false;
        const release = store?.hold?.(token);
        return () => {
            release?.(measured.current);
        };
    }, [width, store, token]);
    useLayoutEffect(() => { if (width > 0) onWidth?.(row, width); }, [width, row, onWidth]);
    const align = style.textAlign === 'left' ? 0 : style.textAlign === 'right' ? 1 : .5;
    const scaleX = width > 0 ? Math.min(1, max / width) : 1;
    const extent = Number(style.fontSize) * 2048;
    return <View pointerEvents="none" style={{
        position:'absolute', top, left:x - align * extent, width:extent, flexDirection:'row', direction:'ltr',
        justifyContent: align === 0 ? 'flex-start' : align === 1 ? 'flex-end' : 'center',
    }}>
        <Text ref={text} maxFontSizeMultiplier={BODY_MAX_FONT_SCALE} numberOfLines={1}
            onLayout={({nativeEvent:{layout:{width:next}}}) => {
                if (!mounted.current || !(next > 0 && Number.isFinite(next))) return;
                measured.current = true;
                store?.set(cacheKey, next, canvasKey);
                setWidth(next);
            }}
            style={[style, width > 0 ? undefined : { opacity: 0 }, {flexShrink:0, transformOrigin: align === 0 ? 'left center' : align === 1 ? 'right center' : 'center',
                transform:[{scaleX}]}]}>{children}</Text>
    </View>;
}
