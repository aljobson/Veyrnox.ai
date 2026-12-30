import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { studioColors as colors } from '../../theme';

const TOP_ROOM = 96;
const INLINE_MIN = 160;

/** Props consumed by the native KeyboardAvoidingView; exported because the Jest RN host mock strips them. */
export function editorToolKeyboardAvoidance(platform: string = Platform.OS) {
    return { behavior: platform === 'ios' ? 'padding' as const : 'height' as const, keyboardVerticalOffset: TOP_ROOM };
}

/**
 * Bottom-anchored tool panel. The editor screen cannot scroll (the timeline owns drag gestures), so an
 * inline panel got squeezed to nothing under the preview and timeline. This overlays a sheet inside the
 * workspace instead; `rail` (advanced tool picker) stays above `children` (the panel itself).
 * The simple tool rows and the tab bar stay under the sheet and keep it clear of the home indicator.
 * `bottom` and `height` come from useOpenPanelLayout, which keeps the sheet off the picture and the keyboard.
 */
export function EditorToolSheet({ rail, children, inline, wide, minHeight, bottom, height }:
    { rail?: ReactNode; children: ReactNode; inline?: boolean; wide?: boolean; minHeight?: number; bottom?: number; height?: number }) {
    // Full editor: take the room left under the timeline, so the timeline stays visible and the panel scrolls below the tool strip.
    if (inline) return <KeyboardAvoidingView testID="editor-tool-sheet" {...editorToolKeyboardAvoidance()}
        style={[local.inline, wide && local.inlineWide, !wide && minHeight ? { minHeight: Math.max(INLINE_MIN, minHeight) } : null]}>{rail}{children}</KeyboardAvoidingView>;
    return <View testID="editor-tool-sheet" style={[local.sheet, { bottom, height }]}>{rail}{children}</View>;
}

const local = StyleSheet.create({
    inline: { flex: 1, minHeight: INLINE_MIN, overflow: 'hidden', backgroundColor: colors.surface },
    inlineWide: { flex: 1.4, minWidth: 220, minHeight: 0, maxWidth: '42%', borderStartWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    sheet: { position: 'absolute', left: 0, right: 0, overflow: 'hidden', borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderColor: colors.border, backgroundColor: colors.surface, elevation: 12, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: -4 } },
});
