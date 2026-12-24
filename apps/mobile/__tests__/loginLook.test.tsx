/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories are hoisted, so they cannot use imports. */
// The owner's login screen: bright tiles, a yellow consent box with its links inside the sentence, and one colour per button.
// These checks use the real shared controls, so a change in any of them that would alter the look fails here.
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import SignIn from '../src/app/sign-in';
import EmailAuth from '../src/app/email';
import * as theme from '../src/theme';
import { legalData } from '../src/lib/legal';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

let mockScheme: 'light' | 'dark' = 'dark';
let mockFrom: string | undefined;
let mockNative = false;
const mockPush = jest.fn(), mockApple = jest.fn(async () => {}), mockOAuth = jest.fn(async () => {});
jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
jest.mock('../src/components/ui/AppearanceContext', () => {
    const look = require('../src/theme');
    return {
        ...jest.requireActual('../src/components/ui/AppearanceContext'),
        themedStyles: (fn: Function) => fn,
        useThemedStyles: (fn: Function) => fn(look.tokensForScheme(mockScheme), look.text, mockScheme),
        useAppearance: () => ({ scheme: mockScheme }),
    };
});
jest.mock('expo-apple-authentication', () => ({
    AppleAuthenticationButton: 'NativeApple',
    AppleAuthenticationButtonType: { CONTINUE: 1 },
    AppleAuthenticationButtonStyle: { BLACK: 2, WHITE: 3 },
}));
jest.mock('../src/auth/AuthProvider', () => ({
    useAuth: () => ({ status: 'signedOut', appleNativeAvailable: mockNative, signInWithApple: mockApple, signInWithOAuth: mockOAuth, signInWithEmail: jest.fn(), signUpWithEmail: jest.fn() }),
}));
jest.mock('expo-router', () => ({
    useIsFocused: () => true,
    Link: ({ children }: any) => children,
    Redirect: () => null,
    useLocalSearchParams: () => ({ from: mockFrom }),
    useCanGoBack: () => false,
    useRouter: () => ({ canGoBack: () => false, replace: jest.fn(), push: mockPush, back: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
    SafeAreaView: require('react-native').View,
    useSafeAreaInsets: () => ({ top: 54, right: 0, bottom: 21, left: 0 }),
}));
jest.mock('../src/components/BrandIntro', () => ({ BrandIntro: () => null }));
jest.mock('../src/components/Logo', () => ({ Logo: () => null }));
jest.mock('../src/auth/TurnstileView', () => ({ TurnstileView: () => null }));
jest.mock('../src/lib/haptics', () => ({ playSelection: jest.fn(), playSuccess: jest.fn(), playError: jest.fn() }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.Modal];

let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1, stopPropagation: jest.fn() };
const flat = (n: TestInstance): any => RN.StyleSheet.flatten(n.props.style) ?? {};
const textOf = (n: TestInstance): string => n.children.map(c => (typeof c === 'string' ? c : textOf(c))).join('');
const all = (test: (n: TestInstance) => boolean) => root.container.queryAll(test);
const labelled = (label: string) => all(n => n.props.accessibilityLabel === label)[0];
const checkbox = () => all(n => n.props.accessibilityRole === 'checkbox')[0];
const links = () => all(n => n.props.accessibilityRole === 'link' && [t('label.Terms'), t('chrome.privacyPolicy')].includes(n.props.accessibilityLabel));
const tap = async (n: TestInstance) => { await act(async () => n.props.onClick(event)); };
const show = async (from?: string) => { mockFrom = from; await act(async () => root.render(<SignIn key={`${from}-${mockScheme}-${mockNative}`} />)); };
const upper = (value: unknown) => String(value).toUpperCase();
const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const over = (top: string, bottom: string, opacity: number) => channels(top).map((v, i) => v * opacity + channels(bottom)[i] * (1 - opacity));

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    jest.clearAllMocks();
    mockScheme = 'dark';
    mockNative = false;
});
afterEach(async () => {
    await act(async () => root.unmount());
    setLocaleFromDevice(['en']);
});

const providers = () => [
    ['apple', t('authGate.continueWithApple')],
    ['google', t('authGate.continueWithGoogle')],
    ['passkey', t('passkey.signIn')],
    ['email', t('signIn.email')],
] as const;
// Apple's button starts with the Apple symbol where the system button is not available.
const spoken = (n: TestInstance) => String(n.props.accessibilityLabel).replace('\uf8ff', '').trim();
const button = (title: string) => all(n => n.props.accessibilityRole === 'button' && spoken(n) === title)[0];

describe('consent', () => {
    test('every way to sign in stays blocked until the box is ticked', async () => {
        await show();
        for (const [, title] of providers()) {
            expect(button(title).props.accessibilityState.disabled).toBe(true);
            await tap(button(title));
        }
        expect(mockOAuth).not.toHaveBeenCalled();
        expect(mockPush).not.toHaveBeenCalled();
        await tap(checkbox());
        for (const [, title] of providers()) expect(button(title).props.accessibilityState.disabled).toBe(false);
        await tap(button(t('authGate.continueWithGoogle')));
        expect(mockOAuth).toHaveBeenCalledWith('google');
        await tap(button(t('passkey.signIn')));
        expect(mockPush).toHaveBeenCalledWith('/passkey');
        await tap(button(t('signIn.email')));
        expect(mockPush).toHaveBeenCalledWith('/email');
    });

    test('the native Apple button is blocked until the box is ticked', async () => {
        mockNative = true;
        await show();
        const native = () => all(n => n.type === 'NativeApple')[0];
        expect(native().parent!.props.pointerEvents).toBe('none');
        await act(async () => native().props.onPress());
        expect(mockApple).not.toHaveBeenCalled();
        await tap(checkbox());
        await act(async () => native().props.onPress());
        expect(mockApple).toHaveBeenCalledTimes(1);
    });

    test('the box is yellow, and a stronger yellow with an edge when ticked', async () => {
        await show();
        expect(upper(flat(checkbox()).backgroundColor)).toBe('#FFE066');
        await tap(checkbox());
        expect(checkbox().props.accessibilityState.checked).toBe(true);
        expect(upper(flat(checkbox()).backgroundColor)).toBe('#FFC61A');
        expect(upper(flat(checkbox()).borderColor)).toBe('#D99A00');
    });

    test('Terms and Privacy Policy are underlined links inside the sentence, not buttons below it', async () => {
        await show();
        expect(links()).toHaveLength(2);
        for (const link of links()) {
            let parent = link.parent;
            while (parent && parent !== checkbox()) parent = parent.parent;
            expect(parent).toBe(checkbox());
            const words = [link, ...link.queryAll(() => true)];
            expect(words.some(n => flat(n).textDecorationLine === 'underline')).toBe(true);
        }
        const sentence = t('signIn.agree', { terms: t('label.Terms'), privacy: t('chrome.privacyPolicy') });
        expect(textOf(checkbox()).replace(/\s/g, '')).toBe(sentence.replace(/\s/g, ''));
        expect(checkbox().props.accessibilityLabel).toBe(sentence);
        expect(sentence).toBe('I agree to the Terms and Privacy Policy.');
    });

    test('each link opens its own document and leaves the tick as it was', async () => {
        await show();
        for (const doc of ['terms', 'privacy'] as const) {
            await tap(links()[doc === 'terms' ? 0 : 1]);
            expect(textOf(root.container)).toContain(legalData(doc, 'en').messages.title);
            expect(checkbox().props.accessibilityState.checked).toBe(false);
            await tap(labelled(t('common.close')));
        }
    });

    test('VoiceOver reaches both documents from the checkbox', async () => {
        await show();
        expect(checkbox().props.accessibilityActions).toEqual([
            { name: 'terms', label: t('signIn.openTerms') },
            { name: 'privacy', label: t('signIn.openPrivacy') },
        ]);
        for (const doc of ['terms', 'privacy'] as const) {
            await act(async () => checkbox().props.onAccessibilityAction({ nativeEvent: { actionName: doc } }));
            expect(textOf(root.container)).toContain(legalData(doc, 'en').messages.title);
            expect(checkbox().props.accessibilityState.checked).toBe(false);
            await tap(labelled(t('common.close')));
        }
    });

    test.each(['de', 'fr'])('%s keeps its translated sentence with both links inside', async locale => {
        setLocaleFromDevice([locale]);
        await show();
        expect(links().map(n => textOf(n))).toEqual([t('label.Terms'), t('chrome.privacyPolicy')]);
        expect(textOf(checkbox()).replace(/\s/g, '')).toBe(checkbox().props.accessibilityLabel.replace(/\s/g, ''));
        expect(checkbox().props.accessibilityLabel).toContain(locale === 'de' ? 'Ich stimme den' : 'J’accepte les');
    });

    // These languages show the English sentence, so a link must be spoken with the English words it shows.
    test.each(['ar', 'es', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'])('%s speaks each link with the words it shows', async locale => {
        setLocaleFromDevice([locale]);
        await show();
        const inside = checkbox().queryAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel);
        expect(inside.map(n => textOf(n))).toEqual(['Terms', 'Privacy Policy']);
        expect(inside.map(n => n.props.accessibilityLabel)).toEqual(['Terms', 'Privacy Policy']);
    });
});

describe.each(['light', 'dark'] as const)('the look in %s mode', scheme => {
    beforeEach(() => { mockScheme = scheme; });

    test.each([undefined, 'existing', 'onboarding', 'preview'])('from=%s shows the same bright tiles with dark text', async from => {
        await show(from);
        for (const [key, fill] of [['signIn.photo', '#FF8FC4'], ['signIn.video', '#6FCBFF'], ['signIn.idea', '#5FE3BB']] as const) {
            const tile = labelled(t(key));
            expect(upper(flat(tile).backgroundColor)).toBe(fill);
            expect(tile.queryAll(n => flat(n).position === 'absolute')).toHaveLength(0);
            const words = tile.queryAll(n => n.children.includes(t(key)))[0];
            expect(upper(flat(words).color)).toBe('#17171A');
            const emoji = tile.queryAll(n => n.children.includes({ 'signIn.photo': '📸', 'signIn.video': '🎬', 'signIn.idea': '✨' }[key]))[0];
            expect(emoji.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no' });
        }
    });

    test.each([undefined, 'existing', 'onboarding', 'preview', 'create'])('from=%s shows Apple, Google, passkey, email in their own colours', async from => {
        await show(from);
        const titles = providers().map(([, title]) => title);
        const shown = all(n => n.props.accessibilityRole === 'button').map(spoken).filter(title => (titles as readonly string[]).includes(title));
        expect(shown).toEqual(titles);
        for (const [title, fill, edge] of [
            [t('authGate.continueWithGoogle'), '#B5E1FF', '#4DB8F0'],
            [t('passkey.signIn'), '#CDB0FF', '#9B6BFF'],
            [t('signIn.email'), '#9EEFD5', '#3CC9A3'],
        ]) {
            if (!checkbox().props.accessibilityState.checked) await tap(checkbox());
            const control = button(title);
            expect(upper(flat(control).backgroundColor)).toBe(fill);
            expect(upper(flat(control).borderColor)).toBe(edge);
            expect(upper(flat(control.queryAll(n => n.children.includes(title))[0]).color)).toBe('#17171A');
        }
        for (const [title, emoji] of [[t('passkey.signIn'), '🔑'], [t('signIn.email'), '✉️']]) {
            expect(button(title).queryAll(n => n.children.includes(emoji))[0].props.accessibilityElementsHidden).toBe(true);
            // Only the words are read out.
            expect(button(title).props.accessibilityLabel).toBe(title);
        }
        // Google's own mark, untinted.
        const mark = button(t('authGate.continueWithGoogle')).queryAll(n => n.props.testID === 'icon:googleG')[0];
        expect(flat(mark.parent!)).toMatchObject({ width: 30, height: 30, borderRadius: 999 });
        expect(upper(flat(mark.parent!).backgroundColor)).toBe('#FFFFFF');
    });

    test('create keeps its own title and has no tiles', async () => {
        await show('create');
        expect(textOf(root.container)).toContain(t('tryCreate.signUpTitle'));
        expect(labelled(t('signIn.photo'))).toBeUndefined();
    });

    test('a button that is off softens its fill and dims its words, and its logo stays at full strength', async () => {
        await show();
        for (const [title, fill, edge] of [
            [t('authGate.continueWithGoogle'), '#CAE9FF', '#7FCCF4'],
            [t('passkey.signIn'), '#DBC6FF', '#B794FF'],
            [t('signIn.email'), '#B9F3E1', '#73D8BD'],
        ]) {
            const off = flat(button(title));
            // The button itself is not faded, so nothing inside it is: only the words are.
            expect(off.opacity).toBe(1);
            expect(upper(off.backgroundColor)).toBe(fill);
            expect(upper(off.borderColor)).toBe(edge);
            const words = flat(button(title).queryAll(n => n.children.includes(title))[0]);
            expect(words.opacity).toBeLessThan(1);
            expect(contrast(over('#17171A', fill, words.opacity), channels(fill))).toBeGreaterThanOrEqual(4.5);
        }
    });

    test('the native Apple button stands out from the card', async () => {
        mockNative = true;
        await show();
        expect(all(n => n.type === 'NativeApple')[0].props.buttonStyle).toBe(scheme === 'dark' ? 3 : 2);
    });
});

test('login words reach 4.5:1 and the link targets 44 points', async () => {
    const look = (theme as any).loginLook;
    expect(look).toBeDefined();
    for (const fill of [...Object.values(look.tiles), look.google.fill, look.passkey.fill, look.email.fill] as string[]) expect(contrast(channels(look.ink), channels(fill))).toBeGreaterThanOrEqual(4.5);
    for (const fill of [look.consent.fill, look.consent.onFill]) for (const ink of [look.consent.ink, look.consent.link]) expect(contrast(channels(ink), channels(fill))).toBeGreaterThanOrEqual(4.5);
    await show();
    for (const link of links()) {
        expect(flat(link)).toMatchObject({ minWidth: 44, minHeight: 44 });
    }
});

test('the email screen keeps its own Google and Apple buttons', async () => {
    await act(async () => root.render(<EmailAuth />));
    expect(upper(flat(button(t('authGate.continueWithGoogle'))).backgroundColor)).toBe(upper(theme.brandColors.google.dark.fill));
});
