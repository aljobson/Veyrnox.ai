import { act } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorToolSheet } from '../src/components/editor/EditorToolSheet';
import { openPanelLayout, useOpenPanelLayout, type OpenPanelSpace } from '../src/components/editor/useOpenPanelLayout';

jest.setTimeout(30000);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PRO_MAX: OpenPanelSpace = { workspace: 629, below: 212, pictureTop: 49, keyboard: 0 };
const SMALL: OpenPanelSpace = { workspace: 409, below: 178, pictureTop: 49, keyboard: 0 };
const pictureBottom = (space: OpenPanelSpace) => space.pictureTop + openPanelLayout(space).previewHeight;
const sheetTop = (space: OpenPanelSpace) => {
    const { sheetBottom, sheetHeight } = openPanelLayout(space);
    return space.workspace - sheetBottom - sheetHeight;
};

describe('the picture stays above an open tool panel', () => {
    it.each([
        ['a large iPhone', PRO_MAX], ['a small iPhone', SMALL],
        ['a large iPhone while typing', { ...PRO_MAX, keyboard: 346 }], ['a small iPhone while typing', { ...SMALL, keyboard: 260 }],
        ['a small iPhone while typing, with the save row showing', { ...SMALL, workspace: 369, keyboard: 260 }], ['a tablet', { workspace: 1000, below: 190, pictureTop: 49, keyboard: 0 }],
    ])('on %s', (_name, space) => {
        expect(pictureBottom(space)).toBeLessThanOrEqual(sheetTop(space) + 1);
        expect(openPanelLayout(space).previewHeight).toBeGreaterThanOrEqual(56);
        expect(openPanelLayout(space).sheetHeight).toBeGreaterThanOrEqual(180);
    });
    it('keeps the playback row in view as well when there is room', () => {
        expect(pictureBottom(PRO_MAX) + 48).toBeLessThanOrEqual(sheetTop(PRO_MAX) + 1);
    });
    it('lifts only by the part of the keyboard the tool rows do not already clear', () => {
        expect(openPanelLayout({ ...PRO_MAX, keyboard: 346 }).sheetBottom).toBe(346 - 212);
        expect(openPanelLayout({ ...PRO_MAX, keyboard: 100 }).sheetBottom).toBe(0);
    });
    it('never grows past the workspace when there is almost no height', () => {
        const { sheetBottom, sheetHeight } = openPanelLayout({ workspace: 150, below: 120, pictureTop: 49, keyboard: 0 });
        expect(sheetBottom + sheetHeight).toBeLessThanOrEqual(150);
    });
});

describe('the measured layout reaches the screen', () => {
    let root: Root, latest: ReturnType<typeof useOpenPanelLayout>;
    const listeners: Record<string, (event: { endCoordinates: { height: number } }) => void> = {};
    function Harness() {
        latest = useOpenPanelLayout(956, 62);
        return <View testID="workspace" onLayout={latest.onWorkspaceLayout}>
            <View testID="picture" onLayout={latest.onPictureLayout} />
            <EditorToolSheet bottom={latest.sheetBottom} height={latest.sheetHeight}><Text>panel</Text></EditorToolSheet>
        </View>;
    }
    const find = (id: string) => root.container.queryAll(node => node.props.testID === id)[0];
    const layout = (id: string, box: { y: number; height: number }) => act(async () => find(id).props.onLayout({ nativeEvent: { layout: { x: 0, width: 440, ...box } } }));
    beforeEach(async () => {
        jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: typeof listeners[string]) => {
            listeners[name] = listener; return { remove: () => { delete listeners[name]; } };
        }) as unknown as typeof Keyboard.addListener);
        root = createRoot(); await act(async () => root.render(<Harness />));
    });
    afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

    it('uses the measured heights, so a taller strip above the picture makes the picture shorter', async () => {
        await layout('workspace', { y: 0, height: 629 }); await layout('picture', { y: 49, height: 190 });
        const before = latest.previewHeight;
        await layout('picture', { y: 89, height: 190 });
        expect(latest.previewHeight).toBeLessThan(before);
        expect(StyleSheet.flatten(find('editor-tool-sheet').props.style)).toMatchObject({ position: 'absolute', height: latest.sheetHeight, bottom: 0 });
    });
    it('rises with the keyboard, comes back down after it, and stops listening on close', async () => {
        await layout('workspace', { y: 0, height: 629 });
        const show = listeners.keyboardWillShow ?? listeners.keyboardDidShow, hide = listeners.keyboardWillHide ?? listeners.keyboardDidHide;
        await act(async () => show({ endCoordinates: { height: 346 } }));
        expect(latest.sheetBottom).toBeGreaterThan(0);
        expect(49 + latest.previewHeight).toBeLessThanOrEqual(629 - latest.sheetBottom - latest.sheetHeight + 1);
        await act(async () => hide({ endCoordinates: { height: 0 } }));
        expect(latest.sheetBottom).toBe(0);
        await act(async () => root.unmount());
        expect(Object.keys(listeners)).toHaveLength(0);
        root = createRoot();
    });
});
