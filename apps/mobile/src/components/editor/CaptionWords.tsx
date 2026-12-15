import { useState } from 'react';
import type { TextStyle } from 'react-native';
import { Platform, Text, View } from 'react-native';
import { captionPresentation, WORD_STYLE } from '../../../../../app/veyrnox/_lib/editorWords.mjs';
import { editorTextOverlayStyles } from '../../lib/editorTextPreview';
import type { TextClip } from '../../lib/nativeEditorModel';
import { styles } from './fullEditorStyles';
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
        const lines = presentation.text.split('\n').map(line => {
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
    const content = (children ?? '').split('\n');
    const rows = lines ?? content;
    const size = item.size * canvas.height / 100;
    const scale = size / Number(style.fontSize);
    const step = Number(style.lineHeight ?? Number(style.fontSize) * 1.2) * scale;
    const scaled = { ...style, fontSize: size, lineHeight: step,
        letterSpacing: Number(style.letterSpacing ?? 0) * scale, paddingHorizontal: 0 };
    // A late layout callback belongs to the old row and cannot resize its replacement.
    const geometry = JSON.stringify([canvas.width, canvas.height, scaled, item.x, item.y]);
    return <>{rows.map((line,index) => <FittedLine key={geometry + ':' + index + ':' + content[index]} style={scaled} max={canvas.width * .92}
        x={item.x * canvas.width} top={item.y * canvas.height + (index - rows.length / 2) * step}>{line}</FittedLine>)}</>;
}

// Measure unconstrained, then squeeze only the horizontal axis around the line centre.
function FittedLine({ style, max, x, top, children }: {
    style: TextStyle; max: number; x: number; top: number; children: React.ReactNode;
}) {
    const [width, setWidth] = useState(0);
    const drawn = Math.min(max,width);
    const center = x + (style.textAlign === 'left' ? drawn/2 : style.textAlign === 'right' ? -drawn/2 : 0);
    // Center the natural line using flex layout even before its first measurement.
    const extent = Math.max(max, Number(style.fontSize)*420);
    const align = style.textAlign === 'left' ? 'flex-start' : style.textAlign === 'right' ? 'flex-end' : 'center';
    const initialLeft = align === 'flex-start' ? x : align === 'flex-end' ? x - extent : x - extent/2;
    const origin = align === 'flex-start' ? x : align === 'flex-end' ? x - max : x - max/2;
    return <View style={{position:'absolute', top, left:origin, width:max, overflow:width ? 'visible' : 'hidden'}}>
        <View style={{ left:(width ? center-width/2 : initialLeft) - origin, width:extent,
        justifyContent:width ? 'flex-start' : align, flexDirection:'row', direction:'ltr' }}>
            <Text allowFontScaling={false} numberOfLines={1} onLayout={event=>setWidth(event.nativeEvent.layout.width)}
                style={[style,{ flexShrink:0, transform:[{scaleX:width ? drawn/width : 1}] }]}>{children}</Text>
        </View>
    </View>;
}
