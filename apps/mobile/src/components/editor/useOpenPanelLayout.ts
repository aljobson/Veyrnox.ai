import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, Platform, type LayoutChangeEvent, type View } from 'react-native';

/** The panel's share of the space it splits with the picture, and its limits in points. */
const SHEET_SHARE = 0.55, SHEET_MIN = 180, SHEET_MAX = 420;
const PICTURE_MIN = 56, PICTURE_MAX = 240;
/** The picture gives up height for the playback row, but never below this. */
const PICTURE_COMFORT = 160, PLAYBACK_ROW = 48;
/** Used until the screen has been measured: header above the workspace, tool rows and tab bar below it. */
const HEADER_ESTIMATE = 64, BARS_ESTIMATE = 200, PICTURE_TOP_ESTIMATE = 49;

export type OpenPanelSpace = {
    /** Height of the area the preview, timeline and panel share. */
    workspace: number;
    /** Window height under that area: the tool rows and tab bar. */
    below: number;
    /** Distance from the top of that area to the picture. */
    pictureTop: number;
    keyboard: number;
};
export type OpenPanelLayout = { sheetBottom: number; sheetHeight: number; previewHeight: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Splits the workspace so the whole picture stays above the open panel, with or without the keyboard. */
export function openPanelLayout({ workspace, below, pictureTop, keyboard }: OpenPanelSpace): OpenPanelLayout {
    // The tool rows already hold the panel off the bottom edge, so only the rest of the keyboard has to be cleared.
    const sheetBottom = Math.max(0, keyboard - below);
    const room = Math.max(0, workspace - sheetBottom);
    const sheetHeight = Math.round(Math.min(room, clamp(room * SHEET_SHARE, SHEET_MIN, SHEET_MAX)));
    const picture = room - sheetHeight - pictureTop;
    const shared = Math.max(picture - PLAYBACK_ROW, Math.min(picture, PICTURE_COMFORT));
    return { sheetBottom, sheetHeight, previewHeight: Math.round(clamp(shared, PICTURE_MIN, PICTURE_MAX)) };
}

/** Height of the on-screen keyboard while it is up, so the panel can ride above it. */
function useKeyboardHeight(): number {
    const [keyboard, setKeyboard] = useState(0);
    useEffect(() => {
        const ios = Platform.OS === 'ios';
        const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => setKeyboard(event.endCoordinates.height));
        const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(0));
        return () => { show.remove(); hide.remove(); };
    }, []);
    return keyboard;
}

/** Measures the simple editor's workspace and lays out the open panel and the picture inside it. */
export function useOpenPanelLayout(windowHeight: number, topInset: number) {
    const keyboard = useKeyboardHeight();
    const workspaceRef = useRef<ComponentRef<typeof View>>(null);
    const [workspace, setWorkspace] = useState<number | null>(null);
    const [bottomEdge, setBottomEdge] = useState<number | null>(null);
    const [pictureTop, setPictureTop] = useState(PICTURE_TOP_ESTIMATE);
    const onWorkspaceLayout = useCallback((event: LayoutChangeEvent) => {
        setWorkspace(event.nativeEvent.layout.height);
        workspaceRef.current?.measureInWindow?.((_x, y, _width, height) => { if (height > 0) setBottomEdge(y + height); });
    }, []);
    const onPictureLayout = useCallback((event: LayoutChangeEvent) => setPictureTop(event.nativeEvent.layout.y), []);
    const layout = openPanelLayout({
        workspace: workspace ?? windowHeight - topInset - HEADER_ESTIMATE - BARS_ESTIMATE,
        below: bottomEdge === null ? BARS_ESTIMATE : Math.max(0, windowHeight - bottomEdge), pictureTop, keyboard,
    });
    return { ...layout, workspaceRef, onWorkspaceLayout, onPictureLayout };
}
