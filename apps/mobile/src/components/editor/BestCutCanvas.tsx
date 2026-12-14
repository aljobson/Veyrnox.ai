import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { canvasAspectSize, type Timeline } from '../../lib/nativeEditorModel';
import { useEditorFrame, type FrameStore } from './editorFrameStore';
import { formatTimecode } from '../../lib/editorTimeline';
import { Text } from '../ui';

export function fittedCanvas(width: number, height: number, aspect: Timeline['aspect']) {
    const size = canvasAspectSize(aspect) ?? { width: 16, height: 9 };
    const scale = Math.min(width / size.width, height / size.height);
    return { width: size.width * scale, height: size.height * scale };
}

export function BestCutCanvas({ aspect, children }: { aspect: Timeline['aspect']; children: ReactNode }) {
    const [box, setBox] = useState({ width: 0, height: 0 });
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => setBox({ width, height })}>
        {box.width > 0 && box.height > 0 && <View testID="best-cut-canvas" style={{ ...fittedCanvas(box.width, box.height, aspect), overflow: 'hidden' }}>
            {children}
        </View>}
    </View>;
}

export function PreviewPosition({ store, fps, total }: { store: FrameStore; fps: number; total: number }) {
    const frame = useEditorFrame(store);
    return <Text variant="caption">{formatTimecode(frame, fps)} / {formatTimecode(total, fps)}</Text>;
}
