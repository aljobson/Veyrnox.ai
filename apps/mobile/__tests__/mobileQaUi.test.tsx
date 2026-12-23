jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { Text, Button, AppearanceContext } from '../src/components/ui';
import { CreateTypeTabs } from '../src/components/create/CreateTypeTabs';
import { DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';
import { useAnnouncement } from '../src/lib/useAnnouncement';
import { fontScaleCap } from '../src/lib/a11y';
import { MessageBubble } from '../src/components/chat/MessageBubble';

jest.mock('react-native', () => {
    const actual = jest.requireActual('react-native');
    return Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(actual),
        useWindowDimensions: { enumerable: true, value: () => ({ width: 390, height: 844, scale: 3, fontScale: 3.12 }) },
    });
});
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({}), useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));
jest.mock('../src/components/chat/DraftCards', () => ({ DraftCards: () => require('react').createElement(require('../src/components/ui').Button, { label: 'Use draft', onPress: jest.fn() }) }));
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
void [RN.View, RN.Text, RN.Pressable, RN.Image];
let root: Root;
beforeEach(() => { jest.clearAllMocks(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });
const style = (node: any) => RN.StyleSheet.flatten(node.props.style);

test('Create types open as a menu and keep whole words at the largest system and app text size', async () => {
    await act(async () => root.render(<AppearanceContext value={{ ...DEFAULT_APPEARANCE, textSize: 'xl' }}>
        <CreateTypeTabs value="image" onChange={jest.fn()} />
    </AppearanceContext>));
    const menu = root.container.queryAll(n => n.props.testID === 'create-type-menu')[0];
    await act(async () => { menu.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    const tabs = root.container.queryAll(n => n.props.accessibilityRole === 'menuitem');
    expect(tabs).toHaveLength(4);
    for (const tab of tabs) {
        expect(style(tab).width).toBeUndefined();
        const label = tab.queryAll(n => n.children.includes(tab.props.accessibilityLabel))[0];
        expect(label.props.numberOfLines).toBeUndefined();
        expect(label.props.maxFontSizeMultiplier).toBe(fontScaleCap('footnote'));
    }
});
test('every ui Text variant defaults to its policy cap', async () => {
    for (const variant of ['display', 'title1', 'title2', 'title3', 'body', 'bodyStrong', 'callout', 'footnote', 'caption', 'micro'] as const) {
        await act(async () => root.render(<Text variant={variant}>Readable</Text>));
        const text = root.container.queryAll(n => n.children.includes('Readable'))[0];
        expect(text.props.allowFontScaling).toBe(true);
        expect(text.props.maxFontSizeMultiplier).toBe(fontScaleCap(variant));
    }
});
test('iOS status announcements deduplicate rerenders but announce a later repeated state', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    function Status({ value }: { value: string }) { useAnnouncement(value); return null; }
    for (const value of ['Saving', 'Saving', 'Saved', 'Saved', 'Saving']) await act(async () => root.render(<Status value={value} />));
    expect(announce.mock.calls.map(c => c[0])).toEqual(['Saved', 'Saving']);
});
test('event identity announces repeated identical successful actions once per event', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    function Status({ event }: { event: number | null }) {
        useAnnouncement(event === null ? null : 'Song added', { everywhere: true, eventKey: event ?? undefined }); return null;
    }
    for (const event of [null, 1, 1, 2]) await act(async () => root.render(<Status event={event} />));
    expect(announce.mock.calls.map(c => c[0])).toEqual(['Song added', 'Song added']);
});
test('disabled primary rich labels use tertiary ink on the surface without opacity', async () => {
    const settings = { ...DEFAULT_APPEARANCE, theme: 'light' as const };
    const p = tokensForScheme('light', settings);
    await act(async () => root.render(<AppearanceContext value={settings}><Button label="Buy" disabled><Text tone="onAccent">Buy</Text></Button></AppearanceContext>));
    const button = root.container.queryAll(n => n.props.accessibilityRole === 'button')[0];
    expect(style(button).backgroundColor).toBe(p.surface);
    expect(style(button).opacity ?? 1).toBe(1);
    expect(style(button.queryAll(n => n.children.includes('Buy'))[0]).color).toBe(p.textTertiary);
});
test('only message text is grouped; draft actions are siblings outside that accessible element', async () => {
    await act(async () => root.render(<MessageBubble message={{ id: 'm', role: 'assistant', content: 'A draft' }} sending={false} drafts={[{} as never]} />));
    const message = root.container.queryAll(n => n.props.accessibilityLabel === 'Assistant: A draft')[0];
    expect(message.props.accessible).toBe(true);
    expect(message.queryAll(n => n.props.accessibilityLabel === 'Use draft')).toHaveLength(0);
    expect(message.parent!.props.accessible).not.toBe(true);
    expect(message.parent!.queryAll(n => n.props.accessibilityLabel === 'Use draft')).toHaveLength(1);
});

test.each([1.3, 2, 0])('ui Text respects an explicit multiplier of %s', async cap => {
    await act(async () => root.render(<Text variant="title3" maxFontSizeMultiplier={cap}>Title</Text>));
    const text = root.container.queryAll(n => n.children.includes('Title'))[0];
    expect(text.props.maxFontSizeMultiplier).toBe(cap);
});
test('opening an editor with Saved status is silent, then announces changed status', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    function Status({ value }: { value: string | null }) { useAnnouncement(value); return null; }
    for (const value of ['Saved', ' Saved ', 'Saved']) await act(async () => root.render(<Status value={value} />));
    expect(announce).not.toHaveBeenCalled();
    for (const value of ['Unsaved', 'Unsaved', 'Saving', 'Saved', null, 'Saved']) await act(async () => root.render(<Status value={value} />));
    expect(announce.mock.calls.map(c => c[0])).toEqual(['Unsaved', 'Saving', 'Saved', 'Saved']);
});
