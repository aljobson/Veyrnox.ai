import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { FeatureTour } from '../src/components/paywall/FeatureTour';
import { CURATED_POSTERS } from '../src/lib/cinemaViewer';
import { GOAL_PREVIEW_CYCLE_MS } from '../src/lib/firstRunShowcaseClips';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

// PAYWALL-TOUR-MOBILE-01: three pages a person can swipe, one tool each, above the plans on the hard paywall.
const mockStage = jest.fn();
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: (props: unknown) => { mockStage(props); return null; } }));
let mockReduced: boolean | null = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ ...jest.requireActual('../src/components/ui/useReducedMotion'), useReducedMotionResolved: () => mockReduced }));
let mockFront = true;
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView];

const WIDTH = 360;
const TITLES = ['paywallOffer.guide.studio', 'tabs.editor', 'menu.cinema'] as const;
let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const byId = (id: string) => root.container.queryAll(n => n.props.testID === id);
const bars = () => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.onClick);
const shown = () => bars().findIndex(n => n.props.accessibilityState.selected);
const films = () => Object.fromEntries(mockStage.mock.calls.map(([props]) => [props.lockedClipId, props.presented]));
const pages = () => [0, 1, 2].map(n => byId(`tour-page-${n}`)[0]);
const pager = () => byId('tour-pages')[0];
const render = async () => { await act(async () => root.render(<FeatureTour presented={mockFront} width={WIDTH} />)); };
/** The player says that the film's first picture is on screen. */
const begins = (id: string) => act(async () => mockStage.mock.calls.filter(([props]) => props.lockedClipId === id).at(-1)![0].onFirstFrame());
const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const settle = (page: number) => act(async () => pager().props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: page * WIDTH, y: 0 } } }));

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    setLocaleFromDevice(['en']);
    mockReduced = false;
    mockFront = true;
    mockStage.mockClear();
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

test('shows Music Studio, the Editor and AI Social Streaming, in that order, each with a line about it', async () => {
    await render();
    expect(bars().map(n => n.props.accessibilityLabel)).toEqual(TITLES.map(key => t(key)));
    expect(pages().map(textOf)).toEqual([
        t('paywallOffer.guide.studio') + t('paywallOffer.guide.studioBody'),
        t('tabs.editor') + t('paywallOffer.guide.editingBody'),
        t('menu.cinema') + t('paywallOffer.guide.streamingBody'),
    ]);
    expect(shown()).toBe(0);
});

test('only the page on show plays its film, and a closed offer plays none', async () => {
    await render();
    expect(films()).toEqual({ 'edit-music': true, 'edit-a-video': false });
    expect(mockStage.mock.calls.every(([props]) => props.firstRun)).toBe(true);
    await settle(1);
    expect(films()).toEqual({ 'edit-music': false, 'edit-a-video': true });
    mockFront = false;
    await render();
    expect(films()).toEqual({ 'edit-music': false, 'edit-a-video': false });
});

test('the streaming page shows titles people can really watch there, and says that free watching is by the month', async () => {
    await render();
    const posters = pages()[2].queryAll(n => Array.isArray(n.props.source) || !!n.props.source?.uri).map(n => JSON.stringify(n.props.source));
    for (const path of Object.values(CURATED_POSTERS)) expect(posters.some(source => source.includes(path))).toBe(true);
    expect(textOf(pages()[2])).toMatch(/free each month/i);
    expect(textOf(pages()[2])).not.toMatch(/Instagram|Facebook|YouTube|TikTok/);
});

test('moves to the next page after each whole film and starts again after the last', async () => {
    await render();
    await begins('edit-music');
    await wait(GOAL_PREVIEW_CYCLE_MS - 1);
    expect(shown()).toBe(0);
    await wait(1);
    expect(shown()).toBe(1);
    await begins('edit-a-video');
    await wait(GOAL_PREVIEW_CYCLE_MS);
    expect(shown()).toBe(2);
    await wait(GOAL_PREVIEW_CYCLE_MS);
    expect(shown()).toBe(0);
    await wait(GOAL_PREVIEW_CYCLE_MS);
    expect(shown()).toBe(1);
});

test('a slow film still gets its whole length once its first picture is there', async () => {
    await render();
    await wait(GOAL_PREVIEW_CYCLE_MS * 1.5);
    expect(shown()).toBe(0);
    await begins('edit-music');
    await wait(GOAL_PREVIEW_CYCLE_MS - 1);
    expect(shown()).toBe(0);
    await wait(1);
    expect(shown()).toBe(1);
});

test('a film that never comes does not hold the tour for ever', async () => {
    await render();
    await wait(GOAL_PREVIEW_CYCLE_MS * 2);
    expect(shown()).toBe(1);
});

test('a turned phone keeps the page it was on, at the new width', async () => {
    await render();
    await settle(1);
    await act(async () => root.render(<FeatureTour presented width={700} />));
    expect(shown()).toBe(1);
    expect(pages().map(n => Number(RN.StyleSheet.flatten(n.props.style).width))).toEqual([700, 700, 700]);
});

test('stops moving by itself once the person touches it', async () => {
    await render();
    await begins('edit-music');
    await act(async () => byId('feature-tour')[0].props.onTouchStart({ nativeEvent: {} }));
    await wait(GOAL_PREVIEW_CYCLE_MS * 3);
    expect(shown()).toBe(0);
});

test('a bar opens its page and ends the moving', async () => {
    await render();
    await act(async () => bars()[2].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(shown()).toBe(2);
    await wait(GOAL_PREVIEW_CYCLE_MS * 2);
    expect(shown()).toBe(2);
});

test.each([
    ['Reduce Motion is on', () => { mockReduced = true; }],
    ['the motion setting is not known yet', () => { mockReduced = null; }],
    ['a screen reader is on', () => { jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true); }],
    ['the screen reader setting cannot be read', () => { jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockRejectedValue(new Error('unreadable')); }],
    ['the offer is not on show', () => { mockFront = false; }],
])('never moves by itself when %s', async (_name, arrange) => {
    arrange();
    await render();
    await wait(GOAL_PREVIEW_CYCLE_MS * 3);
    expect(shown()).toBe(0);
});

test('a screen reader meets only the page on show, and every bar is big enough to tap', async () => {
    await render();
    await settle(1);
    expect(pages().map(n => n.props.accessibilityElementsHidden)).toEqual([true, false, true]);
    expect(pages().map(n => n.props.importantForAccessibility)).toEqual(['no-hide-descendants', 'auto', 'no-hide-descendants']);
    for (const bar of bars()) expect(Number(RN.StyleSheet.flatten(bar.props.style).height)).toBeGreaterThanOrEqual(44);
});
