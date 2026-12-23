jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import TabsLayout from '../src/app/(app)/(tabs)/_layout';
import { AppTabBar } from '../src/components/AppTabBar';
import { LanguageChoice } from '../src/components/LanguageChoice';
import { saveLanguage, saveLanguageSync, syncPendingAccountLanguage } from '../src/lib/languageStore';
import { reloadAppAsync } from 'expo';
import { LanguageGate } from '../src/components/LanguageGate';
import * as direction from '../src/lib/languageDirection';
import { changeLanguage } from '../src/lib/languageTransition';
import { CATALOGS, getLocale, setLocaleFromDevice, startupLocale, t } from '../src/lib/i18n';
import { DEFAULT_APPEARANCE } from '../src/theme';
let mockStored: string | null = null;
let mockStatus = 'signedOut';
const mockBack = jest.fn();
declare const __dirname: string;
const mockReplace = jest.fn();
let mockCanGoBack = true;
const mockScreens: any[] = [];
const spanish = CATALOGS.es as Record<string, string>;
const originalTab = spanish['tabs.library'];
jest.mock('../src/lib/languageStore', () => ({ readLanguage: () => mockStored, loadLanguage: async () => mockStored, saveLanguage: jest.fn(async (code: string) => { mockStored = code; return true; }), saveLanguageSync: jest.fn((code: string) => { mockStored = code; return true; }), saveAccountLanguage: jest.fn(), syncPendingAccountLanguage: jest.fn(async () => {}) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ generation: 0, sessionGeneration: () => 0, beginSessionTask: () => ({ gen: 0, user: 'u', current: () => true, tokens: async () => null }), status: mockStatus, canReloadSession: () => false, api: {} }) }));
jest.mock('expo', () => ({ reloadAppAsync: jest.fn() }));
jest.mock('../src/components/BrandSplash', () => ({ BrandSplash: (props: any) => require('react').createElement('splash', props) }));
jest.mock('../src/components/BrandHeader', () => ({ BrandHeader: () => require('react').createElement('brand-header') }));
jest.mock('../src/components/Reveal', () => ({ Reveal: ({ active, index, children }: any) => require('react').createElement('reveal', { active, index }, children) }));
const pastSplash = async () => { await act(async () => root.container.queryAll(n => n.type === 'splash')[0].props.onFinish()); };
const choiceHidden = () => root.container.queryAll(n => n.props.importantForAccessibility === 'no-hide-descendants').length;
jest.mock('expo-router', () => {
    const React = require('react');
    const Tabs = ({ children }: any) => React.createElement('tabs', null, children);
    Tabs.Screen = (props: any) => { mockScreens.push(props); return null; };
    return { Tabs, useGlobalSearchParams: () => ({}), useSegments: () => [], usePathname: () => '/sign-in', useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => mockCanGoBack }) };
});
jest.mock('../src/components/HeaderChips', () => ({ HeaderRight: () => null }));
jest.mock('../src/components/Logo', () => ({ Logo: () => null }));
jest.mock('../src/components/MenuDrawer', () => ({ MenuButton: () => null }));
jest.mock('../src/components/ui', () => {
    const React = require('react');
    return {
        useAppearance: () => ({ settings: require('../src/theme').DEFAULT_APPEARANCE, scheme: 'dark' }),
        Text: ({ children, ...props }: any) => React.createElement('text', props, children),
        Icon: () => null,
        Chip: (props: any) => React.createElement('chip', props),
        Button: (props: any) => React.createElement('button', props),
        themedStyles: (fn: any) => fn(require('../src/theme').tokensForScheme('dark')),
        useThemedStyles: (s: any) => s,
    };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
void [RN.View, RN.ScrollView, DEFAULT_APPEARANCE];
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockStored = null; mockStatus = 'signedOut'; jest.clearAllMocks(); mockCanGoBack = true; mockScreens.length = 0; spanish['tabs.library'] = 'Biblioteca'; setLocaleFromDevice(['en']); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); if (originalTab === undefined) delete spanish['tabs.library']; else spanish['tabs.library'] = originalTab; });
test('reloading an already mounted LTR layout remounts its titles and accessibility labels in Spanish', async () => {
    await act(async () => root.render(<><TabsLayout /><AppTabBar /></>));
    const before = mockScreens.find(s => s.name === 'library').options;
    expect(before.title).toBe(t('tabs.library'));
    await act(async () => {
        expect(await changeLanguage('es', '/language', { signedIn: true, canReloadSession: () => true }, {
            active: ['en', 'es'], saveReturn: async () => true, load: async () => 'en',
            save: async code => { mockStored = code; return true; }, direction: jest.fn(),
            reload: async () => { root.unmount(); setLocaleFromDevice([startupLocale(mockStored, ['de-DE'], ['en', 'es'])]); root = createRoot(); root.render(<><TabsLayout /><AppTabBar /></>); },
        })).toBe(true);
    });
    const after = mockScreens.filter(s => s.name === 'library').at(-1).options;
    expect(getLocale()).toBe('es');
    expect(after.title).toBe('Biblioteca');
    expect(after.title).not.toBe(before.title);
    const libraryTab = root.container.queryAll(n => n.props.testID === 'app-tab-library')[0];
    expect(libraryTab.props.accessibilityLabel).toBe('Biblioteca');
    // The mounted layout must use the newly selected app catalog.
    expect(t('label.Library')).toBe('Biblioteca');
});
test('first screen bypasses English-only and offers exactly the injected active choices otherwise', async () => {
    await act(async () => root.render(<LanguageGate active={['en']}><RN.Text>Sign-in fixture</RN.Text></LanguageGate>));
    expect(root.container.queryAll(n => n.props.label === 'English')).toHaveLength(0);
    await act(async () => root.render(<LanguageGate active={['en', 'es']}><RN.Text>Sign-in fixture</RN.Text></LanguageGate>));
    await pastSplash();
    const labels = root.container.queryAll(n => n.props.label === 'English' || n.props.label === 'Español').map(n => n.props.label);
    expect(labels).toEqual(['English', 'Español']);
    expect(root.container.queryAll(n => n.props.children === 'Sign-in fixture')).toHaveLength(0);
});

test.each(['loading', 'signedIn'])('the first-launch gate never flashes while %s', async status => {
    mockStatus = status;
    await act(async () => root.render(<LanguageGate active={['en', 'es']}><RN.Text>Restoring</RN.Text></LanguageGate>));
    expect(root.container.queryAll(n => n.props.label === 'English')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.children === 'Restoring')).toHaveLength(1);
});
test('the gate only attempts a pending-choice sync after restoration completes', async () => {
    mockStatus = 'loading';
    await act(async () => root.render(<LanguageGate><RN.Text>App</RN.Text></LanguageGate>));
    expect(syncPendingAccountLanguage).not.toHaveBeenCalled();
    mockStatus = 'signedIn';
    await act(async () => root.render(<LanguageGate><RN.Text>App</RN.Text></LanguageGate>));
    expect(syncPendingAccountLanguage).toHaveBeenCalledTimes(1);
});
test('Account chooser returns on reselecting the current language without storage or reload', async () => {
    mockStatus = 'signedIn';
    await act(async () => root.render(<LanguageChoice active={['en', 'es']} returnPath="/language" />));
    await act(async () => root.container.queryAll(n => n.type === 'button')[0].props.onPress());
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(saveLanguage).not.toHaveBeenCalled();
    expect(reloadAppAsync).not.toHaveBeenCalled();
});
test('after a reload nothing is behind the screen: Continue goes to Account instead of doing nothing', async () => {
    mockStatus = 'signedIn';
    mockCanGoBack = false;
    await act(async () => root.render(<LanguageChoice active={['en', 'es']} returnPath="/account" />));
    await act(async () => root.container.queryAll(n => n.type === 'button')[0].props.onPress());
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/account');
});
test('Account chooser lists all eleven languages and applies a pick only on Continue', async () => {
    mockStatus = 'signedIn';
    await act(async () => root.render(<LanguageChoice returnPath="/account" />));
    const chips = () => root.container.queryAll(n => n.type === 'chip');
    expect(chips()).toHaveLength(11);
    await act(async () => chips()[5].props.onPress());
    expect(chips()[5].props.selected).toBe(true);
    expect(getLocale()).toBe('en');
    expect(reloadAppAsync).not.toHaveBeenCalled();
});
test('the initially selected off-screen language scrolls into view once, not on unrelated rerenders', async () => {
    setLocaleFromDevice(['ko']);
    const scrollTo = jest.spyOn(RN.ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    await act(async () => root.render(<LanguageChoice active={['en', 'ko']} returnPath="/account" />));
    const scroller = root.container.queryAll(n => n.props.persistentScrollbar)[0];
    const options = root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup')[0];
    const selected = root.container.queryAll(n => n.props.testID === 'language-row-ko')[0];
    await act(async () => {
        scroller.props.onLayout({ nativeEvent: { layout: { height: 200 } } });
        options.props.onLayout({ nativeEvent: { layout: { y: 140 } } });
        selected.props.onLayout({ nativeEvent: { layout: { y: 280, height: 44 } } });
        scroller.props.onContentSizeChange(320, 520);
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 344, animated: false });
    await act(async () => {
        scroller.props.onContentSizeChange(320, 540);
        root.render(<LanguageChoice active={['en', 'ko']} returnPath="/account" />);
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockRestore();
});
test('an explicit language pick owns one animated reveal and later layout changes do not repeat it', async () => {
    const scrollTo = jest.spyOn(RN.ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    await act(async () => root.render(<LanguageChoice active={['en', 'ko']} returnPath="/account" />));
    const scroller = root.container.queryAll(n => n.props.persistentScrollbar)[0];
    const options = root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup')[0];
    const english = root.container.queryAll(n => n.props.testID === 'language-row-en')[0];
    const korean = root.container.queryAll(n => n.props.testID === 'language-row-ko')[0];
    await act(async () => {
        scroller.props.onLayout({ nativeEvent: { layout: { height: 200 } } });
        options.props.onLayout({ nativeEvent: { layout: { y: 40 } } });
        english.props.onLayout({ nativeEvent: { layout: { y: 0, height: 44 } } });
        korean.props.onLayout({ nativeEvent: { layout: { y: 380, height: 44 } } });
        scroller.props.onContentSizeChange(320, 520);
    });
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => root.container.queryAll(n => n.props.label === '한국어')[0].props.onPress());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 344, animated: true });
    await act(async () => {
        korean.props.onLayout({ nativeEvent: { layout: { y: 384, height: 44 } } });
        scroller.props.onContentSizeChange(320, 560);
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    scrollTo.mockRestore();
});
test('overflow fade reserves scroll clearance and disappears at the true bottom', async () => {
    await act(async () => root.render(<LanguageChoice active={['en', 'es']} returnPath="/account" />));
    const scroller = root.container.queryAll(n => n.props.persistentScrollbar)[0];
    expect(RN.StyleSheet.flatten(scroller.props.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(80);
    await act(async () => {
        scroller.props.onLayout({ nativeEvent: { layout: { height: 200 } } });
        scroller.props.onContentSizeChange(320, 500);
    });
    expect(root.container.queryAll(n => n.props.testID === 'language-more')).toHaveLength(1);
    await act(async () => scroller.props.onScroll({ nativeEvent: { contentOffset: { y: 300 } } }));
    expect(root.container.queryAll(n => n.props.testID === 'language-more')).toHaveLength(0);
});
test('the language screen returns to Account after a reload', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../src/app/(app)/language.tsx'), 'utf8');
    expect(src).toContain('returnPath="/account"');
});
test('a screen restored after a language reload keeps the tabs behind it (the app stack is anchored on tabs)', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '../src/app/(app)/_layout.tsx'), 'utf8');
    expect(src).toMatch(/export const unstable_settings = \{ anchor: '\(tabs\)' \}/);
});
test('first launch fades the brand page into the language choice, which sits underneath from the start', async () => {
    await act(async () => root.render(<LanguageGate active={['en', 'es']}><RN.Text>Sign-in fixture</RN.Text></LanguageGate>));
    expect(root.container.queryAll(n => n.type === 'splash')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.label === 'English')).toHaveLength(1);
    expect(choiceHidden()).toBe(1);
    expect(root.container.queryAll(n => n.type === 'brand-header')).toHaveLength(1);
    // The rows wait, unseen, until the splash starts to dissolve, then ease in under it.
    expect(root.container.queryAll(n => n.type === 'reveal').map(n => n.props.active)).toEqual([false, false]);
    await act(async () => root.container.queryAll(n => n.type === 'splash')[0].props.onFadeStart());
    expect(root.container.queryAll(n => n.type === 'reveal').map(n => n.props.active)).toEqual([true, true]);
    expect(root.container.queryAll(n => n.type === 'reveal').map(n => n.props.index)).toEqual([0, 1]);
    await pastSplash();
    expect(root.container.queryAll(n => n.type === 'splash')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.label === 'English')).toHaveLength(1);
    expect(choiceHidden()).toBe(0);
});
test('the account language screen does not repeat the brand page', async () => {
    mockStatus = 'signedIn';
    await act(async () => root.render(<LanguageChoice active={['en', 'es']} returnPath="/language" />));
    expect(root.container.queryAll(n => n.type === 'splash')).toHaveLength(0);
    expect(root.container.queryAll(n => n.type === 'brand-header')).toHaveLength(0);
    expect(root.container.queryAll(n => n.type === 'reveal')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.label === 'English')).toHaveLength(1);
});
test('first launch remembers an unchanged device language and advances to sign-in without reload', async () => {
    await act(async () => root.render(<LanguageGate active={['en', 'es']}><RN.Text>Sign-in fixture</RN.Text></LanguageGate>));
    await pastSplash();
    await act(async () => root.container.queryAll(n => n.type === 'button')[0].props.onPress());
    expect(saveLanguageSync).toHaveBeenCalledWith('en', true);
    expect(root.container.queryAll(n => n.props.children === 'Sign-in fixture')).toHaveLength(1);
    expect(reloadAppAsync).not.toHaveBeenCalled();
});


test.each([true, false])('confirming the current locale only reconciles native direction after first launch, firstLaunch=%s', async firstLaunch => {
    const repair = jest.spyOn(direction, 'reconcileLanguageDirection').mockResolvedValue(true);
    const complete = jest.fn();
    mockStatus = firstLaunch ? 'signedOut' : 'signedIn';
    try {
        await act(async () => root.render(<LanguageChoice active={['en', 'de']} returnPath={firstLaunch ? '/sign-in' : '/language'} onComplete={firstLaunch ? complete : undefined} />));
        await act(async () => root.container.queryAll(n => n.type === 'button')[0].props.onPress());
        if (firstLaunch) {
            expect(repair).not.toHaveBeenCalled();
            expect(complete).toHaveBeenCalledTimes(1);
        } else {
            expect(repair).toHaveBeenCalledWith('/language', expect.objectContaining({ signedIn: true }));
            expect(mockBack).toHaveBeenCalledTimes(1);
        }
    } finally { repair.mockRestore(); }
});


test('the recovery startup does not consume or send a pending account-language choice', async () => {
    mockStatus = 'signedIn';
    mockStored = 'de';
    const repaired = jest.spyOn(direction.directionReconciler, 'handledRepair').mockReturnValue(true);
    try {
        await act(async () => root.render(<LanguageGate><RN.Text>App</RN.Text></LanguageGate>));
        expect(syncPendingAccountLanguage).not.toHaveBeenCalled();
    } finally { repaired.mockRestore(); }
});

test('a rejected direction reconciliation reports a fixed issue and leaves children usable', async () => {
    mockStored = 'en'; mockStatus = 'signedIn';
    const report = jest.spyOn(require('../src/lib/crash'), 'captureIssue').mockImplementation(() => {});
    const reconcile = jest.spyOn(direction, 'reconcileLanguageDirection').mockRejectedValue(new Error('private native value'));
    try {
        await act(async () => root.render(<LanguageGate><RN.Text>App remains usable</RN.Text></LanguageGate>));
        expect(report).toHaveBeenCalledWith('language_direction_failed', {});
        expect(root.container.queryAll(n => n.props.children === 'App remains usable')).toHaveLength(1);
    } finally { report.mockRestore(); reconcile.mockRestore(); }
});

test('a new person who picks a language returns to the start, so the first-run questions still show', async () => {
    const transition = require('../src/lib/languageTransition');
    const change = jest.spyOn(transition, 'changeLanguage').mockResolvedValue(true);
    const ready = jest.spyOn(direction.directionReconciler, 'beforeChoice').mockResolvedValue(true);
    await act(async () => root.render(<LanguageGate active={['en', 'es']}><RN.Text>Sign-in fixture</RN.Text></LanguageGate>));
    await pastSplash();
    await act(async () => root.container.queryAll(n => n.props.label === 'Español')[0].props.onPress());
    const go = root.container.queryAll(n => n.type === 'button' && n.props.label === t('vibe.language.continue'))[0];
    await act(async () => { await go.props.onPress(); });
    expect(change).toHaveBeenCalledWith('es', '/', expect.anything(), expect.anything());
    change.mockRestore(); ready.mockRestore();
});
