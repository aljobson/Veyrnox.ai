import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { livePictureStyle, livePictureWindows, type LiveWindow } from '../../lib/editorLivePicture';
import { fittedMediaStyle } from '../../lib/editorMotionPreview';
import type { EditorPreviewTransition } from '../../lib/editorPreviewPlan';
import type { Clip, Media } from '../../lib/nativeEditorModel';
import { useEditorFrame, type FrameStore } from './editorFrameStore';
type Size = { width: number; height: number };
/** Shows only the part of its children inside the window. Its views are always there: adding or removing one would reload a video. */
export function LiveCut({ window, width, height, testID, children }: Size & { window: LiveWindow | null; testID?: string; children: ReactNode }) {
    const box: ViewStyle = window ? { left: window.left, top: window.top, width: window.width, height: window.height, borderRadius: window.radius ?? 0, overflow: 'hidden' }
        : { left: 0, top: 0, width, height, borderRadius: 0, overflow: 'visible' };
    return <View testID={testID} pointerEvents="none" collapsable={false} style={[styles.part, box]}>
        <View pointerEvents="none" collapsable={false} style={[styles.part, { left: -(window?.left ?? 0), top: -(window?.top ?? 0), width, height }]}>{children}</View></View>;
}
export function EditorTransformLayer({ clip, media, frameStore, transition, children }: { clip: Clip; media: Media; frameStore: FrameStore; transition?: EditorPreviewTransition | null; children: ReactNode }) {
    const frame = useEditorFrame(frameStore), [size, setSize] = useState({ width: 0, height: 0 }), offset = frame - clip.start;
    const fitted = fittedMediaStyle(clip, media, size.width, size.height), picture = { width: fitted.width, height: fitted.height };
    const { cut, mask } = livePictureWindows(clip, offset, fitted.width, fitted.height, transition);
    return <View testID="editor-transform-layout" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.layout]}
        onLayout={event => { const { width, height } = event.nativeEvent.layout; setSize({ width, height }); }}>
        <View testID="editor-transform-picture" style={[styles.part, fitted, livePictureStyle(clip, offset, size.width, size.height, transition)]}>
            <LiveCut testID="editor-live-cut" window={cut} {...picture}><LiveCut testID="editor-live-mask" window={mask} {...picture}>{children}</LiveCut></LiveCut></View>
    </View>;
}
const styles = StyleSheet.create({ layout: { direction: 'ltr' }, part: { position: 'absolute' } });
