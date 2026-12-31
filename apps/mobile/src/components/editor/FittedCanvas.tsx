import { useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

type Size = { width: number; height: number };

/** The largest canvas of this shape that fits the room. */
export function fitCanvas(room: Size, ratio: number): Size {
    const width = room.height * ratio;
    return width <= room.width ? { width, height: room.height } : { width: room.width, height: room.width / ratio };
}

/**
 * A canvas that always keeps its shape. An `aspectRatio` alone does not: when `maxWidth` or `maxHeight`
 * cuts one side the other stays, and titles, sized by the canvas height, come out bigger than in the export.
 */
export function FittedCanvas({ ratio, roomStyle, style, children }: {
    ratio: number; roomStyle: StyleProp<ViewStyle>; style: StyleProp<ViewStyle>; children: ReactNode;
}) {
    const [room, setRoom] = useState<Size | null>(null);
    return <View testID="editor-canvas-room" style={[roomStyle, { aspectRatio: ratio }]} onLayout={({ nativeEvent: { layout: { width, height } } }) =>
        setRoom(old => old?.width === width && old.height === height ? old : { width, height })}>
        <View testID="editor-canvas" style={[style, room && room.width > 0 && room.height > 0 ? fitCanvas(room, ratio) : { width: '100%', height: '100%' }]}>{children}</View>
    </View>;
}
