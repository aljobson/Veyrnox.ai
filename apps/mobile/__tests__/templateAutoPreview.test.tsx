import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { SwapTemplatePreview } from '../src/components/templates/SwapTemplatePreview';
import { TemplateAutoPreview } from '../src/components/templates/TemplateAutoPreview';
import { t } from '../src/lib/i18n';

const url = 'https://x/p.mp4', posterUrl = 'https://x/p.webp';
let mockFocused = true;
jest.mock('expo-router', () => ({ useFocusEffect: (cb: any) => require('react').useEffect(() => (mockFocused ? cb() : undefined), [cb, mockFocused]) }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({ ...jest.requireActual('../src/components/templates/TemplatePreviewControls'), TemplateVideoLayer: 'TemplateVideoLayer' }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: 'InlineMedia' }));
jest.mock('../src/lib/templateSwap/preview', () => ({ useSwapPreview: () => ({ title: 'T', posterUrl: 'https://x/p.webp', videoUrl: 'https://x/p.mp4', ratio: 0.5625 }) }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ActivityIndicator, RN.AppState];

let root: Root;
const shown = (type: string) => root.container.queryAll((n) => n.type === type);
const playing = () => shown('TemplateVideoLayer').map((n) => n.props.url);
const button = (key: 'music.play' | 'music.pause') => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === `${t(key)}, T` && typeof n.props.onClick === 'function');
const press = (key: 'music.play' | 'music.pause') => act(async () => button(key)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
// The phone's own Reduce Motion switch: what it answers when asked, and what it tells every listener when it changes.
const reduceMotion = (on: boolean) => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
    for (const [name, tell] of jest.mocked(RN.AccessibilityInfo.addEventListener).mock.calls as unknown as [string, (value: boolean) => void][]) if (name === 'reduceMotionChanged') tell(on);
};
const appState = (state: RN.AppStateStatus) => act(async () => { for (const [name, tell] of jest.mocked(RN.AppState.addEventListener).mock.calls) if (name === 'change') tell(state); });
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockFocused = true; reduceMotion(false); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

describe.each([
    ['the template page', () => <TemplateAutoPreview url={url} posterUrl={posterUrl} title="T" aspectRatio={0.5625} />],
    ['the swap page', () => <SwapTemplatePreview id="t" title="T" pinned />],
])('the preview on %s', (_page, preview) => {
    const show = (focused = true) => { mockFocused = focused; return act(async () => root.render(preview())); };
    const waysToLeave: [string, () => Promise<void>, () => Promise<void>][] = [
        ['another page is opened', () => show(false), () => show()],
        ['the app is left', () => appState('background'), () => appState('active')],
    ];

    test('starts by itself over its still, with no button to start it', async () => {
        await show();
        expect(playing()).toEqual([url]); expect(shown('Image')[0].props.source).toEqual({ uri: posterUrl });
        expect([...button('music.play'), ...button('music.pause')]).toEqual([]);
    });

    test.each(waysToLeave)('stops when %s and starts again on return', async (_way, leave, comeBack) => {
        await show();
        await leave(); expect(playing()).toEqual([]);
        await comeBack(); expect(playing()).toEqual([url]);
    });

    test('with Reduce Motion on stays a still until a tap plays it, and another tap stops it', async () => {
        reduceMotion(true);
        await show();
        expect(playing()).toEqual([]); expect(shown('Image')[0].props.source).toEqual({ uri: posterUrl });
        await press('music.play'); expect(playing()).toEqual([url]);
        await press('music.pause'); expect(playing()).toEqual([]);
    });

    test.each(waysToLeave)('with Reduce Motion on stops when %s and waits for another tap on return', async (_way, leave, comeBack) => {
        reduceMotion(true);
        await show(); await press('music.play');
        await leave(); expect(playing()).toEqual([]);
        await comeBack(); expect(playing()).toEqual([]);
        await press('music.play'); expect(playing()).toEqual([url]);
    });

    test('turning Reduce Motion on stops it, and turning it off starts it again', async () => {
        await show();
        await act(async () => reduceMotion(true)); expect(playing()).toEqual([]); expect(button('music.play')).toHaveLength(1);
        await act(async () => reduceMotion(false)); expect(playing()).toEqual([url]); expect(button('music.pause')).toEqual([]);
    });

    test('neither starts nor offers a button before the phone has said which way the setting is', async () => {
        jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockReturnValue(new Promise(() => {}));
        await show();
        expect(playing()).toEqual([]); expect(button('music.play')).toEqual([]);
    });

    test.each([false, true])('gives way to the tap-to-play player when its clip cannot load (Reduce Motion %s)', async (reduced) => {
        reduceMotion(reduced);
        await show(); if (reduced) await press('music.play');
        await act(async () => shown('TemplateVideoLayer')[0].props.onFail());
        expect(playing()).toEqual([]); expect(shown('InlineMedia').map((n) => [n.props.url, n.props.autoplay])).toEqual([[url, undefined]]);
    });
});

test('a preview with no still does not crash the page', async () => {
    await act(async () => root.render(<TemplateAutoPreview url={url} posterUrl={null} title="T" aspectRatio={1} />));
    expect(playing()).toEqual([url]);
});
