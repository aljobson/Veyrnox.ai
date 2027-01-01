import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import MotionTemplatePage from '../src/app/(app)/templates/motion/[id]';
import { MotionRow } from '../src/components/home/MotionRow';
import { MotionTemplateList } from '../src/components/templates/MotionTemplateList';
import { t } from '../src/lib/i18n';
import { HOME_MOTION_TEMPLATES, MOTION_TEMPLATES, motionShots, motionVideoUrl } from '../src/lib/motionTemplates';
import type { CatalogModel } from '../src/lib/media';

const mockPush = jest.fn(); const mockCatalog = jest.fn(); const mockLayer = jest.fn();
let mockId = 'first-light', mockField: any, mockList: any;
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({ id: mockId }), useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: {} }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 500 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/components/create/CreateResult', () => ({ CreateResult: () => null }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: (cb: any) => mockCatalog(cb) }));
jest.mock('../src/components/ui', () => ({ ...jest.requireActual('../src/components/ui'), TextField: (props: any) => { mockField = props; return null; } }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({ ...jest.requireActual('../src/components/templates/TemplatePreviewControls'), TemplateVideoLayer: (props: any) => { mockLayer(props.url); return null; } }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.slice(0, 4).map((item: any) => React.createElement(View, { key: item.id }, props.renderItem({ item }))), props.data.length ? null : props.ListEmptyComponent);
} }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.AppState];

const veo: CatalogModel = { id: 'veo', name: 'Veo Lite', modality: 'text-to-video', credits: 23, gated: false, durations: [8, 5], capabilities: { inputs: { prompt: { max: 3500 }, aspect_ratio: { values: ['9:16', '16:9', '1:1'] } } } };
const each = 46, total = 138; // 8 seconds is two 5-second units.
let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const byLabel = (label: string, role = 'button') => root.container.queryAll((n) => n.props.accessibilityRole === role && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const press = (label: string, role?: string) => act(async () => byLabel(label, role)[0].props.onClick(event));
const text = () => JSON.stringify(root.container.queryAll((n) => n.children.some((c) => typeof c === 'string')).map((n) => n.children.join('')));
// The phone's own Reduce Motion switch: what it answers when asked, and what it tells every listener when it changes.
const reduceMotion = (on: boolean) => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(on);
    for (const [name, tell] of jest.mocked(RN.AccessibilityInfo.addEventListener).mock.calls as unknown as [string, (value: boolean) => void][]) if (name === 'reduceMotionChanged') tell(on);
};
// What the list reports as it scrolls: the tiles at least half on screen, then those with any part on screen.
const report = (half: unknown[], any: unknown[] = half) => act(async () => [half, any].forEach((items, i) => mockList.viewabilityConfigCallbackPairs[i].onViewableItemsChanged({ viewableItems: items.map((item) => ({ item })) })));
const appState = (state: RN.AppStateStatus) => { for (const [name, tell] of jest.mocked(RN.AppState.addEventListener).mock.calls) if (name === 'change') tell(state); };
const cardLabel = (name: string) => `${name}, ${t('motionTemplates.price', { count: 3, credits: total })}`;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockId = 'first-light';
    mockCatalog.mockImplementation(async (cb: any) => { cb([veo]); return [veo]; }); reduceMotion(false); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

describe('the template page', () => {
    test('shows the three shots, what each costs and the total, and opens a shot in Create', async () => {
        await act(async () => root.render(<MotionTemplatePage />));
        expect(text()).toContain('First light');
        for (const shot of motionShots(MOTION_TEMPLATES[0], '')) expect(text()).toContain(shot.step);
        expect(text()).toContain(t('motionTemplates.cost', { credits: each, count: 3, total }));
        await press(t('motionTemplates.makeShot', { number: 2 }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/[modelId]', params: expect.objectContaining({ modelId: 'veo', prompt: motionShots(MOTION_TEMPLATES[0], '')[1].prompt, aspect: '9:16', duration: '8' }) });
    });

    test('its preview plays by itself, or with Reduce Motion on after a tap', async () => {
        await act(async () => root.render(<MotionTemplatePage />));
        expect(mockLayer).toHaveBeenCalledWith(motionVideoUrl('first-light'));
        await act(async () => reduceMotion(true)); mockLayer.mockClear();
        await press(`${t('music.play')}, First light`);
        expect(mockLayer).toHaveBeenCalledWith(motionVideoUrl('first-light')); expect(byLabel(`${t('music.pause')}, First light`)).toHaveLength(1);
    });

    test('the person\'s own subject goes into every shot', async () => {
        await act(async () => root.render(<MotionTemplatePage />));
        await act(async () => mockField.onChangeText('My red kettle'));
        await press(t('motionTemplates.makeShot', { number: 3 }));
        expect(mockPush.mock.calls[0][0].params.prompt).toMatch(/^My red kettle\./);
        expect(mockField.maxLength).toBe(160);
    });

    test('says so and offers a retry when the prices cannot be read, and never opens Create without one', async () => {
        mockCatalog.mockRejectedValueOnce(new Error('offline'));
        await act(async () => root.render(<MotionTemplatePage />));
        expect(byLabel(t('motionTemplates.makeShot', { number: 1 }))).toHaveLength(0);
        await press(t('recovery.retry'));
        expect(text()).toContain(t('motionTemplates.cost', { credits: each, count: 3, total }));
    });

    test('says the template is not on sale when no model can make it', async () => {
        mockCatalog.mockImplementation(async (cb: any) => { cb([]); return []; });
        await act(async () => root.render(<MotionTemplatePage />));
        expect(text()).toContain(t('presets.notavailablerightnow'));
        expect(byLabel(t('motionTemplates.makeShot', { number: 1 }))).toHaveLength(0);
    });

    test('an unknown template says it is not available', async () => {
        mockId = 'nope';
        await act(async () => root.render(<MotionTemplatePage />));
        expect(text()).toContain(t('presets.thattemplateisnotavailablerightnow'));
    });
});

describe('the list on Templates', () => {
    test('lists every motion template with its total, and narrows by collection and words', async () => {
        await act(async () => root.render(<MotionTemplateList />));
        expect(mockList.data).toHaveLength(MOTION_TEMPLATES.length);
        await press(cardLabel('First light'));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/templates/motion/[id]', params: { id: 'first-light' } });
        await press('Fashion and styling');
        expect(mockList.data.every((item: any) => item.group === 'fashion')).toBe(true);
        await act(async () => mockField.onChangeText('lookbook'));
        expect(mockList.data.map((item: any) => item.id)).toContain('lookbook');
        await act(async () => mockField.onChangeText('zzzz-none'));
        expect(text()).toContain(t('presets.nomatchingeffects'));
    });

    test('only the tiles on screen play, and a tap pauses one', async () => {
        await act(async () => root.render(<MotionTemplateList />));
        expect(mockLayer).not.toHaveBeenCalled();
        await report([MOTION_TEMPLATES[0]]);
        expect(mockLayer).toHaveBeenCalledWith(motionVideoUrl('first-light'));
        mockLayer.mockClear();
        await press(`${t('music.pause')}, First light`);
        expect(mockLayer).not.toHaveBeenCalled();
    });

    const [first, second] = MOTION_TEMPLATES;
    const playing = () => [first, second].filter((item) => byLabel(`${t('music.pause')}, ${item.name}`).length).map((item) => item.name);
    const showBoth = () => report([first, second]);

    test('with Reduce Motion on no tile starts by itself, a tap plays one at a time, and coming back to the app starts nothing', async () => {
        reduceMotion(true);
        await act(async () => root.render(<MotionTemplateList />)); await showBoth();
        expect(mockLayer).not.toHaveBeenCalled();
        await press(`${t('music.play')}, ${first.name}`);
        expect(mockLayer).toHaveBeenCalledWith(motionVideoUrl(first)); expect(playing()).toEqual([first.name]);
        await press(`${t('music.play')}, ${second.name}`);
        expect(playing()).toEqual([second.name]);
        await act(async () => appState('background')); await act(async () => appState('active'));
        expect(playing()).toEqual([]);
    });

    test.each([false, true])('a tap plays a tile that is less than half on screen, until none of it shows (Reduce Motion %s)', async (reduced) => {
        const byItself = reduced ? [] : [first.name];
        reduceMotion(reduced);
        await act(async () => root.render(<MotionTemplateList />)); await report([first], [first, second]);
        expect(playing()).toEqual(byItself);
        await press(`${t('music.play')}, ${second.name}`);
        expect(playing()).toEqual([...byItself, second.name]);
        await report([first]); await report([first], [first, second]);
        expect(playing()).toEqual(byItself);
    });

    test('a tile resumed by a tap plays by itself again when it comes back', async () => {
        await act(async () => root.render(<MotionTemplateList />)); await showBoth();
        await press(`${t('music.pause')}, ${first.name}`); await report([second]); await showBoth();
        expect(playing()).toEqual([second.name]);
        await press(`${t('music.play')}, ${first.name}`); await report([second]); await showBoth();
        expect(playing()).toEqual([first.name, second.name]);
    });

    test('with Reduce Motion on a tile waits for another tap after it scrolls away, or its collection or search changes', async () => {
        reduceMotion(true);
        await act(async () => root.render(<MotionTemplateList />)); await showBoth();
        await press(`${t('music.play')}, ${first.name}`);
        await report([second]); await showBoth();
        expect(playing()).toEqual([]);
        await press(`${t('music.play')}, ${first.name}`); expect(playing()).toEqual([first.name]);
        await press('Fashion and styling'); await press(t('explore.type.all'));
        expect(playing()).toEqual([]);
        await press(`${t('music.play')}, ${first.name}`);
        await act(async () => mockField.onChangeText('zzzz-none')); await act(async () => mockField.onChangeText(''));
        expect(playing()).toEqual([]);
    });

    test('turning Reduce Motion on stops the tiles and does not start one that was paused', async () => {
        await act(async () => root.render(<MotionTemplateList />)); await showBoth();
        await press(`${t('music.pause')}, ${first.name}`);
        expect(playing()).toEqual([second.name]);
        await act(async () => reduceMotion(true));
        expect(playing()).toEqual([]);
        await act(async () => reduceMotion(false));
        expect(playing()).toEqual([second.name]);
    });
});

describe('the Home row', () => {
    test('shows one template from each collection with its total, and opens the template', async () => {
        await act(async () => root.render(<MotionRow catalog={[veo]} moving onLayout={jest.fn()} />));
        for (const item of HOME_MOTION_TEMPLATES) expect(byLabel(cardLabel(item.name))).toHaveLength(1);
        await press(cardLabel(HOME_MOTION_TEMPLATES[1].name));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/templates/motion/[id]', params: { id: HOME_MOTION_TEMPLATES[1].id } });
    });

    test('plays the first two clips only, and keeps the cards while there is no price', async () => {
        await act(async () => root.render(<MotionRow catalog={null} moving onLayout={jest.fn()} />));
        expect(new Set(mockLayer.mock.calls.map(([url]) => url))).toEqual(new Set(HOME_MOTION_TEMPLATES.slice(0, 2).map((item) => motionVideoUrl(item.id))));
        expect(byLabel(HOME_MOTION_TEMPLATES[0].name)).toHaveLength(1);
    });

    test('plays nothing until the row is on screen', async () => {
        await act(async () => root.render(<MotionRow catalog={[veo]} moving={false} onLayout={jest.fn()} />));
        expect(mockLayer).not.toHaveBeenCalled();
        await act(async () => root.render(<MotionRow catalog={[veo]} moving onLayout={jest.fn()} />));
        expect(mockLayer).toHaveBeenCalled();
    });

    test('See all opens the motion list', async () => {
        await act(async () => root.render(<MotionRow catalog={[veo]} moving onLayout={jest.fn()} />));
        await press(t('motionTemplates.seeAll'));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/create/presets', params: { kind: 'motion' } });
    });
});
