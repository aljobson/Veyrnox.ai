/* eslint-disable @typescript-eslint/no-require-imports -- Jest mock factories are hoisted. */
import { act } from 'react';
import { BackHandler } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import Preview from '../src/app/preview';
import SignIn from '../src/app/sign-in';
import Onboarding from '../src/app/onboarding';
import Index from '../src/app/index';
import { PRE_AUTH_ONBOARDING_SLOT, readPreAuthOnboarding } from '../src/lib/preAuthOnboarding';
import { captureIssue } from '../src/lib/crash';
import { t } from '../src/lib/i18n';

jest.setTimeout(20_000);

const mockDisk = new Map<string, string>();
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
let mockFrom: string | undefined;
let mockStatus = 'signedOut';
let mockFirstRun = true;
const mockRelease = jest.fn();
jest.mock('expo-router', () => ({
    useIsFocused: () => true,
    useRouter: () => mockRouter,
    useCanGoBack: () => mockRouter.canGoBack(),
    useLocalSearchParams: () => ({ from: mockFrom }),
    Stack: { Screen: () => null },
    Link: ({ children }: any) => children,
    Redirect: (props: any) => require('react').createElement(require('react-native').View, { ...props, testID: 'redirect' }),
}));
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
    deleteItemAsync: jest.fn(async (key: string) => { mockDisk.delete(key); }),
}));
jest.mock('../src/lib/launchSplash', () => ({
    useReleaseLaunchSplash: (ready: boolean) => require('react').useEffect(() => { if (ready) mockRelease(); }, [ready]),
}));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ status: mockStatus, appleNativeAvailable: false }) }));
jest.mock('../src/lib/signupDraft', () => ({ firstRunEnabled: () => mockFirstRun }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
jest.mock('../src/lib/markWelcomeSeen', () => ({ markWelcomeSeen: jest.fn(async () => undefined) }));
jest.mock('../src/lib/haptics', () => ({ playSelection: jest.fn() }));
jest.mock('../src/lib/useAnnouncement', () => ({ useAnnouncement: jest.fn() }));
jest.mock('../src/lib/cinema', () => ({ fetchTitlesPage: async () => ({ titles: [] }), posterUrl: jest.fn() }));
jest.mock('../src/lib/presets', () => ({ fetchPresets: async () => [], presetPrice: jest.fn() }));
jest.mock('../src/components/BrandIntro', () => ({ BrandIntro: () => null }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../src/components/LoadingSkeleton', () => ({ LoadingSkeleton: () => null }));
jest.mock('../src/components/SignedInRedirect', () => ({ SignedInRedirect: () => require('react').createElement(require('react-native').View, { testID: 'signed-in-redirect' }) }));
jest.mock('../src/components/FirstRunQuestion', () => ({ FirstRunQuestion: (props: any) => require('react').createElement(require('react-native').View, { ...props, testID: 'first-question' }) }));
jest.mock('../src/components/FirstRunFollowUp', () => ({ FirstRunFollowUp: (props: any) => require('react').createElement(require('react-native').View, { ...props, testID: 'follow-up' }) }));
jest.mock('../src/components/ui/ConsentRow', () => ({ ConsentRow: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 54, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/components/ui', () => {
    const React = require('react'), RN = require('react-native');
    const control = ({ label, children, ...props }: any) => React.createElement(RN.View, { ...props, accessibilityLabel: label }, label, children);
    return { Button: control, Card: control, Text: RN.Text, AuthProviderButton: control, VividCard: control, Icon: () => null,
        themedStyles: (fn: Function) => fn,
        useThemedStyles: (fn: Function) => { const look = require('../src/theme'); return fn(look.tokensForScheme('dark'), look.text, 'dark'); } };
});

let root: Root;
const completed = { version: 1, role: 'creator', goal: 'image', destination: 'reels', completed: true, pending: true, resume: 'preview', owner: null };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
const backControls = () => root.container.queryAll(n => n.props.accessibilityLabel === t('preview.back'));
const pressBack = () => act(async () => {
    const { onPress, onClick } = backControls()[0].props;
    (onPress ?? onClick)({ nativeEvent: {}, currentTarget: 1, target: 1 });
});
const renderOnboardingAfterBack = async () => {
    expect(await readPreAuthOnboarding()).toMatchObject({ completed: false, role: 'creator', goal: 'image', destination: null });
    mockRouter.replace.mockClear();
    await act(async () => root.render(<Onboarding />));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.testID === 'first-question' && !n.props.loading)).toHaveLength(1);
};
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks(); mockDisk.clear(); mockStatus = 'signedOut'; mockFrom = undefined; mockFirstRun = true;
    mockRouter.canGoBack.mockReturnValue(false);
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify(completed));
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('Preview reopens the record before navigation and the real onboarding route stays on the goal picker', async () => {
    mockRouter.replace.mockImplementationOnce(() => expect(JSON.parse(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!)).toMatchObject({ completed: false }));
    await act(async () => root.render(<Preview />));
    await pressBack();
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await renderOnboardingAfterBack();
});

test('existing-account back reopens before history navigation; real onboarding does not bounce', async () => {
    mockFrom = 'existing'; mockRouter.canGoBack.mockReturnValue(true);
    mockRouter.back.mockImplementationOnce(() => expect(JSON.parse(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!)).toMatchObject({ completed: false }));
    await act(async () => root.render(<SignIn />));
    await pressBack();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await renderOnboardingAfterBack();
});

test.each(['preview', 'sign-in'])('%s failed write stays put and the next press retries', async screen => {
    mockFrom = 'existing';
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('locked'));
    await act(async () => root.render(screen === 'preview' ? <Preview /> : <SignIn />));
    await pressBack();
    expect(mockRouter.replace).not.toHaveBeenCalled(); expect(mockRouter.back).not.toHaveBeenCalled();
    expect((await readPreAuthOnboarding()).completed).toBe(true);
    expect(captureIssue).toHaveBeenCalledWith('onboarding_reopen_failed', expect.anything());
    await pressBack();
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(2);
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
});

test.each(['preview', 'sign-in'])('%s ignores a double press while saving', async screen => {
    mockFrom = 'onboarding';
    const write = deferred<void>();
    jest.mocked(SecureStore.setItemAsync).mockReturnValueOnce(write.promise);
    await act(async () => root.render(screen === 'preview' ? <Preview /> : <SignIn />));
    await pressBack(); await pressBack();
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => write.resolve());
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
});

test.each(['preview', 'sign-in'])('%s back does not navigate if the person signs in while the save is pending', async screen => {
    mockFrom = 'onboarding';
    const write = deferred<void>();
    jest.mocked(SecureStore.setItemAsync).mockReturnValueOnce(write.promise);
    const element = () => (screen === 'preview' ? <Preview /> : <SignIn />);
    await act(async () => root.render(element()));
    await pressBack();
    mockStatus = 'signedIn';
    await act(async () => root.render(element()));
    await act(async () => write.resolve());
    expect(mockRouter.replace).not.toHaveBeenCalledWith('/onboarding');
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test('sign-in auth stays disabled while Back is reopening, and the saved record ends reopened', async () => {
    mockFrom = 'onboarding';
    const write = deferred<void>();
    jest.mocked(SecureStore.setItemAsync).mockImplementationOnce(async (key: string, value: string) => { await write.promise; mockDisk.set(key, value); });
    await act(async () => root.render(<SignIn />));
    await pressBack();
    const providers = () => root.container.queryAll(n => n.props.provider !== undefined && n.props.busy !== undefined);
    expect(providers().length).toBeGreaterThan(0);
    expect(providers().every(n => n.props.busy === true)).toBe(true);
    await act(async () => write.resolve());
    expect(providers().every(n => n.props.busy === false)).toBe(true);
    expect((await readPreAuthOnboarding()).completed).toBe(false);
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
});

test('Preview forward buttons do nothing while Back is reopening', async () => {
    const write = deferred<void>();
    jest.mocked(SecureStore.setItemAsync).mockImplementationOnce(async (key: string, value: string) => { await write.promise; mockDisk.set(key, value); });
    await act(async () => root.render(<Preview />));
    await pressBack();
    const forward = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function' && n.props.accessibilityLabel !== t('preview.back'));
    await act(async () => { for (const n of forward) n.props.onPress(); });
    expect(mockRouter.push).not.toHaveBeenCalled();
    await act(async () => write.resolve());
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
});

test.each(['preview', 'sign-in'])('%s back does not navigate after the screen has gone', async screen => {
    mockFrom = 'onboarding';
    const write = deferred<void>();
    jest.mocked(SecureStore.setItemAsync).mockReturnValueOnce(write.promise);
    await act(async () => root.render(screen === 'preview' ? <Preview /> : <SignIn />));
    await pressBack();
    await act(async () => root.render(<></>));
    await act(async () => write.resolve());
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
});

test.each(['create', 'preview'])('sign-in from %s without history returns to Preview without rewriting answers', async from => {
    mockFrom = from;
    await act(async () => root.render(<SignIn />));
    expect(backControls()[0].children).toContain(t('preview.back'));
    await pressBack();
    expect(mockRouter.replace).toHaveBeenCalledWith('/preview');
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
});

test.each(['create', 'preview', undefined])('sign-in from %s with history uses back without rewriting answers', async from => {
    mockFrom = from; mockRouter.canGoBack.mockReturnValue(true);
    await act(async () => root.render(<SignIn />)); await pressBack();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled(); expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
});

test('sign-in from onboarding without history reopens and replaces', async () => {
    mockFrom = 'onboarding';
    await act(async () => root.render(<SignIn />)); await pressBack();
    expect((await readPreAuthOnboarding()).completed).toBe(false);
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
});

test('direct sign-in without history has no back control', async () => {
    await act(async () => root.render(<SignIn />)); expect(backControls()).toHaveLength(0);
});

test.each(['preview', 'sign-in'])('%s Android back uses the same reopening path', async screen => {
    mockFrom = 'existing';
    const subscribe = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove: jest.fn() });
    await act(async () => root.render(screen === 'preview' ? <Preview /> : <SignIn />));
    await act(async () => { expect(subscribe.mock.calls[0][1]({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true); });
    expect((await readPreAuthOnboarding()).completed).toBe(false);
    expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding');
});

test.each([true, false])('onboarding first-run=%s holds on its spinner and releases incomplete content', async firstRun => {
    mockFirstRun = firstRun;
    const read = deferred<string | null>();
    jest.mocked(SecureStore.getItemAsync).mockReturnValueOnce(read.promise);
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ ...completed, completed: false, destination: null }));
    await act(async () => root.render(<Onboarding />));
    expect(root.container.queryAll(n => n.props.testID === 'onboarding-loading')).toHaveLength(1);
    expect(mockRelease).not.toHaveBeenCalled();
    await act(async () => read.resolve(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!));
    expect(mockRelease).toHaveBeenCalledTimes(1);
});

test.each([true, false])('onboarding first-run=%s completed record redirects without releasing', async firstRun => {
    mockFirstRun = firstRun;
    await act(async () => root.render(<Onboarding />));
    expect(mockRouter.replace).toHaveBeenCalledWith('/preview');
    expect(mockRelease).not.toHaveBeenCalled();
});

test('index loading and redirects never release', async () => {
    mockStatus = 'loading';
    await act(async () => root.render(<Index />)); expect(mockRelease).not.toHaveBeenCalled();
    mockStatus = 'signedOut';
    await act(async () => root.render(<Index />));
    expect(root.container.queryAll(n => n.props.testID === 'redirect' && n.props.href === '/preview')).toHaveLength(1);
    expect(mockRelease).not.toHaveBeenCalled();
});

test('signed-in launch through sign-in renders its redirect without release or back control', async () => {
    mockStatus = 'signedIn'; mockFrom = 'preview';
    await act(async () => root.render(<SignIn />));
    expect(root.container.queryAll(n => n.props.testID === 'signed-in-redirect')).toHaveLength(1);
    expect(mockRelease).not.toHaveBeenCalled(); expect(backControls()).toHaveLength(0);
});

test('Preview signed-out content releases after mount', async () => {
    await act(async () => root.render(<Preview />)); expect(mockRelease).toHaveBeenCalledTimes(1);
});

jest.mock('../src/components/OnboardingOffer', () => ({
    OnboardingOffer: (props: any) => require('react').createElement(require('react-native').View, { ...props, testID: 'legacy-offer' }),
}));

test('legacy finish recovers from a rejected write and allows a successful retry', async () => {
    mockFirstRun = false;
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ ...completed, completed: false, pending: false }));
    await act(async () => { root.render(<Onboarding />); });
    const browse = () => root.container.queryAll(n => n.props.accessibilityLabel === t('onboarding.result.browse'))[0];
    await act(async () => { browse().props.onPress(); });
    const offer = () => root.container.queryAll(n => n.props.testID === 'legacy-offer')[0];
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('locked'));
    await act(async () => { offer().props.close(); });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'alert' && n.children.includes(t('onboarding.intro.error')))).toHaveLength(1);
    await act(async () => { browse().props.onPress(); });
    await act(async () => { offer().props.close(); });
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/preview');
    expect((await readPreAuthOnboarding()).completed).toBe(true);
});
