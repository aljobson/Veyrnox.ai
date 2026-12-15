import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import type { TextStyle } from 'react-native';
import { Platform, Text, View } from 'react-native';
import { captionPresentation, WORD_STYLE } from '../../../../../app/veyrnox/_lib/editorWords.mjs';
import { editorTextOverlayStyles } from '../../lib/editorTextPreview';
import type { TextClip, Timeline } from '../../lib/nativeEditorModel';
import { styles } from './fullEditorStyles';
const splitRows = (value: string) => value.split('\n');
const captionStyle = { ...styles.previewCaption, position: undefined, bottom: undefined, maxWidth: undefined, fontSize: undefined };
export function CaptionWords({ item, frame, fontReady, canvas }: { canvas?: Canvas; item: TextClip; frame: number; fontReady?(family: string): boolean }) {
    const presentation = captionPresentation(item, frame - item.start) as { text: string; ranges: { from: number; to: number }[] };
    if (!presentation.text) return null;
    const layout = editorTextOverlayStyles(item, Platform.OS, { outline: true, customFontReady: !!item.style?.font && !!fontReady?.(item.style.font) });
    const textStyle = layout.text;
    const alignItems = textStyle.textAlign === 'left' ? 'flex-start' : textStyle.textAlign === 'right' ? 'flex-end' : 'center';
    const styled = (line: string, start: number) => {
        const spans = [];
        let cursor = 0;
        for (const range of presentation.ranges) {
            const from = Math.max(0, range.from - start);
            const to = Math.min(line.length, range.to - start);
            if (from >= to) continue;
            if (from > cursor) spans.push(line.slice(cursor, from));
            spans.push(<Text key={from} style={{ color: item.wordStyle?.color || WORD_STYLE.color }}>{line.slice(from, to)}</Text>);
            cursor = to;
        }
        if (cursor < line.length) spans.push(line.slice(cursor));
        return spans;
    };
    if (canvas && canvas.height > 0 && canvas.width > 0) {
        // captionPresentation and slice both index UTF-16, including each newline.
        let offset = 0;
        const lines = splitRows(presentation.text).map(line => {
            const result = styled(line, offset);
            offset += line.length + 1;
            return result;
        });
        return <CanvasText item={item} canvas={canvas} style={textStyle} lines={lines}>{presentation.text}</CanvasText>;
    }
    return <View style={[layout.wrapper, { alignItems }]}>
        <Text style={[captionStyle, textStyle]}>{styled(presentation.text, 0)}</Text>
    </View>;
}

export type Canvas = { width: number; height: number };
export function CanvasText({ item, canvas, style, children, lines }: {
    item: TextClip; canvas: Canvas; style: TextStyle; children?: string; lines?: React.ReactNode[];
}) {
    const content = splitRows(children ?? '');
    const rows = lines ?? content;
    const store = useContext(LineWidths);
    const canvasKey = `${canvas.width}x${canvas.height}`;
    const {scaled,step,geometry} = geometryFor(item,canvas,style);
    return <>{rows.map((line,index) => !content[index] ? null : <FittedLine key={geometry + ':' + index + ':' + content[index]} store={store} canvasKey={canvasKey} cacheKey={geometry + content[index]} style={scaled} max={canvas.width * .92}
        x={item.x * canvas.width} top={item.y * canvas.height + (index - rows.length / 2) * step}>{line}</FittedLine>)}</>;
}

function geometryFor(item: TextClip, canvas: Canvas, style: TextStyle) {
    const size = item.size * canvas.height / 100;
    const scale = size / Number(style.fontSize);
    const step = Number(style.lineHeight ?? Number(style.fontSize) * 1.2) * scale;
    const scaled = { ...style, fontSize: size, lineHeight: step,
        letterSpacing: Number(style.letterSpacing ?? 0) * scale, paddingHorizontal: 0 };
    // A late layout callback belongs to the old row and cannot resize its replacement.
    const geometry = JSON.stringify([canvas.width, canvas.height, scaled, item.x, item.y]);
    return { scaled, step, geometry };
}

// Scoped to one preview. Warm upcoming starts, including word-only changes within a cue.
type WidthStore = {
    get(key: string): number | undefined;
    set(key: string, width: number, canvasKey: string): void;
    hold?(token: string): () => void;
    fail?(token: string): void;
};
const LineWidths = createContext<WidthStore | null>(null);
const DEFERRED_LAYOUT_TIMEOUT_MS = 1500;

export function PreparedText({ timeline, canvas, frame, fontReady, warmAhead = true, onPendingChange, onUnavailableChange, children }: {
    timeline: Timeline; canvas: Canvas; frame: number; fontReady?(family: string): boolean; warmAhead?: boolean;
    onPendingChange?(pending: boolean): void; onUnavailableChange?(unavailable: boolean): void; children: React.ReactNode;
}) {
    const [cache] = useState(() => new Map<string, number>());
    const canvasKey = `${canvas.width}x${canvas.height}`;
    const activeCanvas = useRef(canvasKey);
    // Invalidate previous orientation measurements immediately on canvas size change.
    if (activeCanvas.current !== canvasKey) {
        activeCanvas.current = canvasKey;
        cache.clear();
    }
    const callbacks = useRef({ onPendingChange, onUnavailableChange });
    useLayoutEffect(() => { callbacks.current = { onPendingChange, onUnavailableChange }; });
    const pending = useRef(new Set<string>());
    const failed = useRef(new Set<string>());
    const lastPending = useRef(false);
    const lastUnavailable = useRef(false);
    const notify = useCallback(() => {
        const nextPending = pending.current.size > 0;
        const nextUnavailable = failed.current.size > 0;
        if (nextPending !== lastPending.current) {
            lastPending.current = nextPending;
            callbacks.current.onPendingChange?.(nextPending);
        }
        if (nextUnavailable !== lastUnavailable.current) {
            lastUnavailable.current = nextUnavailable;
            callbacks.current.onUnavailableChange?.(nextUnavailable);
        }
    }, []);
    useEffect(() => () => {
        if (lastPending.current) {
            lastPending.current = false;
            callbacks.current.onPendingChange?.(false);
        }
        if (lastUnavailable.current) {
            lastUnavailable.current = false;
            callbacks.current.onUnavailableChange?.(false);
        }
    }, []);
    const store = useMemo<WidthStore>(() => ({
        get: (key: string) => cache.get(key),
        set: (key: string, width: number, forCanvas: string) => {
            if (activeCanvas.current !== forCanvas || !(width > 0 && Number.isFinite(width))) return;
            if (!cache.has(key) && cache.size >= 128) cache.delete(cache.keys().next().value!);
            cache.set(key, width);
        },
        hold: (token: string) => {
            pending.current.add(token);
            notify();
            return () => {
                const hadPending = pending.current.delete(token);
                const hadFailed = failed.current.delete(token);
                if (hadPending || hadFailed) notify();
            };
        },
        fail: (token: string) => {
            pending.current.delete(token);
            failed.current.add(token);
            notify();
        },
    }), [cache, notify]);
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
        for (const {item,value} of starts.get(frame+ahead) ?? []) {
            const layout = editorTextOverlayStyles(item, Platform.OS, {outline:true,customFontReady:!!item.style?.font && !!fontReady?.(item.style.font)});
            const {geometry,scaled}=geometryFor(item,canvas,layout.text);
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
                <Text numberOfLines={1} allowFontScaling={false} style={[style,{flexShrink:0}]} onLayout={({nativeEvent:{layout:{width}}})=>{
                    store.set(key, width, canvasKey);
                }}>{line}</Text>
            </View>)}
        </View>}
    </LineWidths.Provider>;
}

// On Fabric, offsetWidth reads the shaped, untransformed box synchronously.
// If layout is deferred, hold visibility and playback until the real width arrives.
function FittedLine({ store, canvasKey, cacheKey, style, max, x, top, children }: {
    store: WidthStore | null; canvasKey: string; cacheKey: string;
    style: TextStyle; max: number; x: number; top: number; children: React.ReactNode;
}) {
    const token = useId();
    const text = useRef<ComponentRef<typeof Text>>(null);
    const mounted = useRef(true);
    const [width, setWidth] = useState(() => store?.get(cacheKey) ?? 0);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useLayoutEffect(() => {
        if (width > 0) return;
        const node = text.current;
        if (node && 'offsetWidth' in node) {
            const measured = node.offsetWidth;
            if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) {
                // offsetWidth is rounded to the nearest point.
                setWidth(measured + .5);
                return;
            }
        }
        const release = store?.hold?.(token);
        const timer = store?.fail ? setTimeout(() => store.fail?.(token), DEFERRED_LAYOUT_TIMEOUT_MS) : undefined;
        return () => {
            clearTimeout(timer);
            release?.();
        };
    }, [width, store, token]);
    const align = style.textAlign === 'left' ? 0 : style.textAlign === 'right' ? 1 : .5;
    const scaleX = width > 0 ? Math.min(1, max / width) : 1;
    const extent = Number(style.fontSize) * 2048;
    return <View pointerEvents="none" style={{
        position:'absolute', top, left:x - align * extent, width:extent, flexDirection:'row', direction:'ltr',
        justifyContent: align === 0 ? 'flex-start' : align === 1 ? 'flex-end' : 'center',
    }}>
        <Text ref={text} allowFontScaling={false} numberOfLines={1}
            onLayout={({nativeEvent:{layout:{width:next}}}) => {
                if (!mounted.current || !(next > 0 && Number.isFinite(next))) return;
                store?.set(cacheKey, next, canvasKey);
                setWidth(next);
            }}
            style={[style, width > 0 ? undefined : { opacity: 0 }, {flexShrink:0, transformOrigin: align === 0 ? 'left center' : align === 1 ? 'right center' : 'center',
                transform:[{scaleX}]}]}>{children}</Text>
    </View>;
}
