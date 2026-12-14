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
    const spans = []; let cursor = 0;
    for (const range of presentation.ranges) {
        if (range.from > cursor) spans.push(presentation.text.slice(cursor, range.from));
        spans.push(<Text key={range.from} style={{ color: item.wordStyle?.color || WORD_STYLE.color }}>{presentation.text.slice(range.from, range.to)}</Text>);
        cursor = range.to;
    }
    if (cursor < presentation.text.length) spans.push(presentation.text.slice(cursor));
    if (canvas && canvas.height > 0 && canvas.width > 0) return <CanvasText item={item} canvas={canvas} style={textStyle}>{spans}</CanvasText>;
    return <View style={[layout.wrapper, { alignItems }]}>
        <Text style={[captionStyle, textStyle]}>{spans}</Text>
    </View>;
}

export type Canvas = { width: number; height: number };
export function CanvasText({ item, canvas, style, children }: {
    item: TextClip; canvas: Canvas; style: TextStyle; children: React.ReactNode;
}) {
    const lines = typeof children === 'string' ? children.split('\n') : [children];
    const size = item.size * canvas.height / 100;
    const scale = size / Number(style.fontSize);
    const step = Number(style.lineHeight ?? Number(style.fontSize) * 1.2) * scale;
    const scaled = { ...style, fontSize: size, lineHeight: step,
        letterSpacing: Number(style.letterSpacing ?? 0) * scale, paddingHorizontal: 0 };
    return <>{lines.map((line,index) => <FittedLine key={index} style={scaled} max={canvas.width * .92}
        x={item.x * canvas.width} top={item.y * canvas.height + (index - lines.length / 2) * step}>{line}</FittedLine>)}</>;
}

// Measure unconstrained, then squeeze only the horizontal axis around the line centre.
function FittedLine({ style, max, x, top, children }: {
    style: TextStyle; max: number; x: number; top: number; children: React.ReactNode;
}) {
    const [width, setWidth] = useState(0);
    const drawn = Math.min(max,width);
    const center = x + (style.textAlign === 'left' ? drawn/2 : style.textAlign === 'right' ? -drawn/2 : 0);
    return <View style={{ position:'absolute', top, left:center-width/2, width:Math.max(max, Number(style.fontSize)*420), flexDirection:'row', direction:'ltr' }}>
        <Text allowFontScaling={false} numberOfLines={1} onLayout={event=>setWidth(event.nativeEvent.layout.width)}
            style={[style,{ flexShrink:0, opacity:width?1:0, transform:[{scaleX:width ? drawn/width : 1}] }]}>{children}</Text>
    </View>;
}
