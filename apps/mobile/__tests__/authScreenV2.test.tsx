jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import SignIn from '../src/app/sign-in';
import EmailAuth from '../src/app/email';
const mockApple = jest.fn(),
    mockOAuth = jest.fn(),
    mockEmail = jest.fn(),
    mockReplace = jest.fn(),
    mockPush = jest.fn();
let mockNative = true;
let mockFrom: string | undefined;
let mockPasskeyEnabled = false;
jest.mock('../src/auth/AuthProvider', () => ({
    useAuth: () => ({
        status: 'signedOut',
        appleNativeAvailable: mockNative,
        signInWithApple: mockApple,
        signInWithOAuth: mockOAuth,
        signInWithEmail: mockEmail,
        signUpWithEmail: mockEmail,
    }),
}));
jest.mock('expo-router', () => ({
    useIsFocused: () => true, Link: ({ children }: any) => children, Redirect: () => null, useLocalSearchParams: () => ({ from: mockFrom }), useCanGoBack: () => false, useRouter: () => ({ canGoBack: () => false, replace: mockReplace, push: mockPush, back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 59, bottom: 21, left: 59 }) }));
jest.mock('../src/components/Logo', () => ({ Logo: () => null }));
jest.mock('../src/components/BrandIntro', () => ({ BrandIntro: () => null }));
// This suite checks auth behavior. The decorative sign-in animations have focused coverage of their own;
// mounting them here leaves a parallel Jest worker alive after every assertion has passed.
jest.mock('../src/components/AuthIntro', () => ({ AuthIntro: () => null, claimAuthIntro: () => false }));
jest.mock('../src/components/AuthWaves', () => ({ AuthWaveStatusBar: () => null, AuthWaves: () => null, AuthWaveStrip: () => null }));
jest.mock('../src/auth/TurnstileView', () => ({
    TurnstileView: (props: object) => require('react').createElement(require('react-native').View, { ...props, testID: 'captcha' }),
}));
jest.mock('../src/lib/passkeys', () => ({ passkeyGate: () => mockPasskeyEnabled }));
jest.mock('../src/lib/haptics', () => ({ playSelection: jest.fn(), playSuccess: jest.fn(), playError: jest.fn() }));
jest.mock('../src/components/ui/ConsentRow', () => ({
    ConsentRow: (props: object) => require('react').createElement(require('react-native').View, { ...props, testID: 'consent' }),
}));
jest.mock('../src/components/ui', () => {
    const React = require('react'),
        { View, Text } = require('react-native'),
        theme = require('../src/theme');
    const control = (props: any) => React.createElement(View, { ...props, testID: props.provider ?? props.label });
    return {
        Text: jest.requireActual('../src/components/ui/Text').Text,
        Button: control,
        AuthProviderButton: control,
        TextField: control,
        // The real tabs: they ignore a tap on the side that is already chosen, which a stand-in would hide.
        SegmentedControl: jest.requireActual('../src/components/ui/SegmentedControl').SegmentedControl,
        Icon: () => null,
        themedStyles: (fn: Function) => fn(theme.tokensForScheme('dark'), theme.text, 'dark'),
        useThemedStyles: (s: object) => s,
    };
});
void [RN.View, RN.Text, RN.ScrollView, RN.KeyboardAvoidingView];
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    jest.clearAllMocks();
    mockFrom = undefined;
    mockPasskeyEnabled = false;
});
afterEach(async () => {
    await act(async () => root.unmount());
});
test('sign-in handler gates consent and busy independently of the button', async () => {
    for (const native of [true, false]) {
        mockNative = native;
        await act(async () => root.render(<SignIn key={String(native)} />));
        const apple = () => root.container.queryAll((n) => n.props.testID === 'apple')[0];
        await act(async () => apple().props.onPress());
        expect(mockApple).not.toHaveBeenCalled();
        expect(mockOAuth).not.toHaveBeenCalled();
        await act(async () => root.container.queryAll((n) => n.props.testID === 'consent')[0].props.onChange(true));
        let finish!: () => void;
        const held = new Promise<void>((resolve) => {
            finish = resolve;
        });
        mockApple.mockReturnValue(held);
        mockOAuth.mockReturnValue(held);
        await act(async () => {
            apple().props.onPress();
        });
        await act(async () => {
            apple().props.onPress();
        });
        expect(native ? mockApple : mockOAuth).toHaveBeenCalledTimes(1);
        if (!native) expect(mockOAuth).toHaveBeenCalledWith('apple');
        await act(async () => finish());
        jest.clearAllMocks();
    }
});

test.each(['existing', 'onboarding'])('onboarding %s sign-in keeps the passkey option', async (from) => {
    const { t } = require('../src/lib/i18n');
    mockFrom = from;
    mockPasskeyEnabled = true;
    await act(async () => root.render(<SignIn />));
    const passkey = () => root.container.queryAll((n) => n.props.testID === t('passkey.signIn'))[0];
    expect(passkey()).toBeDefined();
    expect(passkey().props.disabled).toBe(true);
    await act(async () => root.container.queryAll((n) => n.props.testID === 'consent')[0].props.onChange(true));
    expect(passkey().props.disabled).toBe(false);
    await act(async () => passkey().props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/passkey');
});

test.each([true, false])('email provider keeps busy gating without a consent gate (native=%s)', async (native) => {
    mockNative = native;
    let finish!: () => void;
    const held = new Promise<void>((resolve) => { finish = resolve; });
    mockApple.mockReturnValue(held);
    mockOAuth.mockReturnValue(held);
    await act(async () => root.render(<EmailAuth />));
    expect(root.container.queryAll((n) => n.props.testID === 'consent')).toHaveLength(0);
    const apple = () => root.container.queryAll((n) => n.props.testID === 'apple')[0];
    expect(apple().props.consent).toBe(true);
    await act(async () => { apple().props.onPress(); });
    expect(apple().props.busy).toBe(true);
    await act(async () => { apple().props.onPress(); });
    expect(native ? mockApple : mockOAuth).toHaveBeenCalledTimes(1);
    if (!native) expect(mockOAuth).toHaveBeenCalledWith('apple');
    await act(async () => finish());
});
test('email form protects landscape side insets and the home indicator', async () => {
    await act(async () => root.render(<EmailAuth />));
    const scroll = root.container.queryAll(n => n.type === 'RCTScrollView' || n.props.keyboardDismissMode === 'interactive')[0];
    expect(RN.StyleSheet.flatten(scroll.props.contentContainerStyle)).toMatchObject({ paddingLeft: 79, paddingRight: 79, paddingBottom: 45 });
});
test('email submit requires captcha and prevents duplicate requests without consent', async () => {
    const { t } = require('../src/lib/i18n');
    await act(async () => root.render(<EmailAuth />));
    const control = (key: string) => root.container.queryAll((n) => n.props.testID === t(key))[0];
    // The button stays tappable before the security check finishes, so the person sees why nothing happened.
    expect(control('email.signInCta').props.disabled).toBe(false);
    await act(async () => {
        control('authGate.email').props.onChangeText('person@example.test');
        control('email.passwordTitle').props.onChangeText('password123');
    });
    await act(async () => control('email.signInCta').props.onPress());
    expect(mockEmail).not.toHaveBeenCalled();
    // QA 1.12: tapping early must not leave a red "finish the check" line behind once the check is ready.
    expect(root.container.queryAll(n => n.props.children === t('email.securityFirst'))).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.children === t('email.checking')).length).toBeGreaterThan(0);
    let finish!: () => void;
    mockEmail.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    // The queued sign-in is sent by itself when the token arrives.
    await act(async () => root.container.queryAll((n) => n.props.testID === 'captcha')[0].props.onMessage({ type: 'token', token: 'proof' }));
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(root.container.queryAll(n => n.props.children === t('email.securityFirst'))).toHaveLength(0);
    expect(control('email.signInCta').props.disabled).toBe(true);
    await act(async () => { control('email.signInCta').props.onPress(); });
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledWith('person@example.test', 'password123', 'proof');
    await act(async () => finish());
    // The security token is single-use: tapping again sends nothing until a fresh check passes.
    await act(async () => { control('email.signInCta').props.onPress(); });
    expect(mockEmail).toHaveBeenCalledTimes(1);
});

test('email error announces once when it appears', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const { t } = require('../src/lib/i18n');
    mockNative = true;
    mockApple.mockRejectedValueOnce(new Error('private auth details'));
    await act(async () => root.render(<EmailAuth />));
    await act(async () => root.container.queryAll(n => n.props.testID === 'apple')[0].props.onPress());
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(t('signIn.failed'));
    announce.mockRestore();
});

jest.mock('../src/lib/auth/supabaseAuth', () => ({
    ...jest.requireActual('../src/lib/auth/supabaseAuth'),
    resendSignupEmail: jest.fn(),
}));
const { resendSignupEmail: mockResend, AuthError: MockAuthError } = require('../src/lib/auth/supabaseAuth');
const { t: translate } = require('../src/lib/i18n');
const emailControl = (key: string) => root.container.queryAll(n => n.props.testID === translate(key))[0];
const tapTab = async (key: string) => act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'tab' && n.props.accessibilityLabel === translate(key) && typeof n.props.onClick === 'function')[0].props.onClick({ nativeEvent: {} }));
const resendControl = () => root.container.queryAll(n => n.props.accessibilityLabel === translate('email.resendEmailTo', { email: 'person@example.test' }))[0];
const token = async (value = 'fresh') => act(async () => root.container.queryAll(n => n.props.testID === 'captcha')[0].props.onMessage({ type: 'token', token: value }));
const waitCooldown = async () => act(async () => { jest.advanceTimersByTime(60000); });
async function signupPending() {
    jest.useFakeTimers(); mockEmail.mockResolvedValue(false); mockResend.mockResolvedValue(undefined);
    await act(async () => root.render(<EmailAuth />));
    await act(async () => emailControl('email.newHere').props.onPress());
    await act(async () => {
        emailControl('authGate.email').props.onChangeText('person@example.test');
        emailControl('email.passwordTitle').props.onChangeText('password123');
    });
    await token('initial');
    await act(async () => emailControl('email.signUpCta').props.onPress());
}
afterEach(() => jest.useRealTimers());
test('signup shows resend with an address label, starts cooldown, and requires fresh captcha', async () => {
    await signupPending();
    expect(resendControl().props.disabled).toBe(true);
    expect(emailControl('authGate.email').props.value).toBe('person@example.test');
    expect(emailControl('authGate.email').props.editable).toBe(false);
    expect(emailControl('email.passwordTitle')).toBeUndefined();
    await act(async () => resendControl().props.onPress()); expect(mockResend).not.toHaveBeenCalled();
    await waitCooldown();
    await act(async () => resendControl().props.onPress()); expect(mockResend).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.children === translate('email.securityFirst')).length).toBeGreaterThan(0);
    await token('resend-token'); await act(async () => resendControl().props.onPress());
    expect(mockResend).toHaveBeenCalledWith('person@example.test', 'resend-token');
    expect(resendControl().props.disabled).toBe(true);
});
test('resend has one in-flight request even with two immediate taps', async () => {
    await signupPending(); await waitCooldown(); await token();
    let finish!: () => void;
    mockResend.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    await act(async () => { resendControl().props.onPress(); resendControl().props.onPress(); });
    expect(mockResend).toHaveBeenCalledTimes(1);
    expect(resendControl().props.disabled).toBe(true);
    await act(async () => finish());
});
test.each([[429, 'rejected'], [400, 'over_email_send_rate_limit'], [400, 'over_request_rate_limit']])('rate response %s/%s restarts cooldown', async (status, code) => {
    await signupPending(); await waitCooldown(); await token();
    mockResend.mockRejectedValueOnce(new MockAuthError(status, code));
    await act(async () => resendControl().props.onPress());
    expect(resendControl().props.disabled).toBe(true);
    expect(root.container.queryAll(n => n.props.children === translate('email.err.rate')).length).toBeGreaterThan(0);
    await waitCooldown(); expect(resendControl().props.disabled).toBe(false);
});
test('network failure permits retry and the fifth resend caps the attempt', async () => {
    await signupPending(); await waitCooldown();
    mockResend.mockRejectedValue(new MockAuthError(0, 'network'));
    for (let i = 0; i < 5; i++) {
        await token(`cap-${i}`); await act(async () => resendControl().props.onPress());
        expect(resendControl().props.disabled).toBe(i === 4);
    }
    expect(root.container.queryAll(n => n.props.children === translate('email.err.network')).length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.props.children === translate('email.resendLimit')).length).toBeGreaterThan(0);
    await act(async () => resendControl().props.onPress()); expect(mockResend).toHaveBeenCalledTimes(5);
});
test('change address returns to signup with an empty password and creates the corrected account', async () => {
    await signupPending(); await token('unused');
    await act(async () => emailControl('email.changeAddress').props.onPress());
    expect(resendControl()).toBeUndefined();
    expect(emailControl('authGate.email').props.editable).toBe(true);
    expect(emailControl('email.passwordTitle').props.value).toBe('');
    await act(async () => {
        emailControl('authGate.email').props.onChangeText('correct@example.test');
        emailControl('email.passwordTitle').props.onChangeText('new-password');
    });
    await act(async () => emailControl('email.signUpCta').props.onPress()); expect(mockEmail).toHaveBeenCalledTimes(1);
    // The early tap is queued and sent by itself when the fresh token arrives.
    await token('new-signup-token');
    expect(mockEmail).toHaveBeenCalledTimes(2);
    expect(mockEmail).toHaveBeenLastCalledWith('correct@example.test', 'new-password', 'new-signup-token');
    expect(mockResend).not.toHaveBeenCalled();
});
test.each([
    ['the Sign in tab', () => tapTab('oauth.signIn')],
    ['the link at the bottom', () => act(async () => emailControl('authGate.haveAnAccountSignIn').props.onPress())],
])('%s leaves the check-your-email view for a working sign-in form', async (_name, openSignIn) => {
    await signupPending();
    await token('left-over');
    await openSignIn();
    expect(resendControl()).toBeUndefined();
    expect(emailControl('email.changeAddress')).toBeUndefined();
    expect(texts()).not.toContain(translate('email.checkInbox'));
    expect(emailControl('authGate.email').props).toMatchObject({ value: 'person@example.test', editable: true });
    expect(emailControl('email.passwordTitle').props.value).toBe('');
    await act(async () => emailControl('email.passwordTitle').props.onChangeText('password123'));
    mockEmail.mockClear();
    // The earlier check is dropped, so sign-in waits for a new one and is then sent by itself.
    await act(async () => emailControl('email.signInCta').props.onPress());
    expect(mockEmail).not.toHaveBeenCalled();
    await token('sign-in-token');
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledWith('person@example.test', 'password123', 'sign-in-token');
});
test('cooldown announces its start and zero, not every second', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await signupPending();
    expect(announce).toHaveBeenCalledWith(translate('email.resendIn', { seconds: 60 }));
    announce.mockClear();
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(announce).not.toHaveBeenCalled();
    await waitCooldown(); expect(announce).toHaveBeenCalledWith(translate('email.resendReady'));
    announce.mockRestore();
});

const texts = () => root.container.queryAll((n) => n.type === 'Text' || n.type === 'RCTText').map((n) => n.props.children).flat(Infinity);
test('the standard sign-in keeps the accepted creative promise tiles and create sign-up stays compact', async () => {
    const { t } = require('../src/lib/i18n');
    // loginLook.test.tsx checks the colours.
    await act(async () => root.render(<SignIn />));
    expect(texts()).toContain(t('signIn.title'));
    const promises = [t('signIn.photo'), t('signIn.video'), t('signIn.idea')];
    for (const label of promises) {
        const tile = root.container.queryAll(n => n.props.accessibilityLabel === label)[0];
        expect(tile).toBeDefined();
    }

    mockFrom = 'create';
    await act(async () => root.render(<SignIn />));
    expect(texts()).toContain(t('tryCreate.signUpTitle'));
    for (const label of promises) expect(root.container.queryAll(n => n.props.accessibilityLabel === label)).toHaveLength(0);
});
test('the sign-in screen makes no free-credit offer', async () => {
    await act(async () => root.render(<SignIn />));
    expect(texts().join(' ')).not.toMatch(/free credits?|50 credits?/i);
});
test('the email screen makes no free-credit offer in either mode', async () => {
    await act(async () => root.render(<EmailAuth />));
    expect(texts().join(' ')).not.toMatch(/free credits?|50 credits?/i);
    await tapTab('authGate.createAccount');
    expect(emailControl('email.signUpCta')).toBeDefined();
    expect(texts().join(' ')).not.toMatch(/free credits?|50 credits?/i);
});
describe('a security check that arrives after the 15 second limit', () => {
    const captchaSays = async (message: object) => act(async () => root.container.queryAll(n => n.props.testID === 'captcha')[0].props.onMessage(message));
    const shown = (key: string) => texts().join(' ').includes(translate(key));
    async function openLate() {
        jest.useFakeTimers();
        await act(async () => root.render(<EmailAuth />));
        await act(async () => { jest.advanceTimersByTime(15000); });
        expect(shown('email.captchaFailed')).toBe(true);
        expect(emailControl('email.securityRetry')).toBeDefined();
    }
    test('loading late takes the red message and the retry button away', async () => {
        await openLate();
        await captchaSays({ type: 'ready' });
        expect(shown('email.captchaFailed')).toBe(false);
        expect(texts().join(' ')).not.toContain('no_response');
        expect(emailControl('email.securityRetry')).toBeUndefined();
    });
    test('showing the tick box asks for it instead of reporting a failure', async () => {
        await openLate();
        await captchaSays({ type: 'interactive', on: true });
        expect(shown('email.captchaFailed')).toBe(false);
        expect(shown('email.securityFirst')).toBe(true);
        expect(shown('email.checking')).toBe(false);
        await captchaSays({ type: 'interactive', on: false });
        expect(shown('email.checking')).toBe(true);
        await token();
        expect(shown('email.securityReady')).toBe(true);
        expect(shown('email.securityFirst')).toBe(false);
    });
    test('a sign-in tapped while the box waits is sent once it is ticked', async () => {
        mockEmail.mockResolvedValue(undefined);
        await openLate();
        await captchaSays({ type: 'interactive', on: true });
        await act(async () => {
            emailControl('authGate.email').props.onChangeText('person@example.test');
            emailControl('email.passwordTitle').props.onChangeText('password123');
        });
        await act(async () => emailControl('email.signInCta').props.onPress());
        expect(mockEmail).not.toHaveBeenCalled();
        expect(shown('email.checking')).toBe(false);
        await token('ticked');
        expect(mockEmail).toHaveBeenCalledTimes(1);
        expect(mockEmail).toHaveBeenCalledWith('person@example.test', 'password123', 'ticked');
    });
    test('a real failure after a late load is still reported with its code', async () => {
        await openLate();
        await captchaSays({ type: 'interactive', on: true });
        await captchaSays({ type: 'error', code: '300031' });
        expect(shown('email.captchaFailed')).toBe(true);
        expect(texts().join(' ')).toContain('300031');
        expect(shown('email.securityFirst')).toBe(false);
        expect(emailControl('email.securityRetry')).toBeDefined();
    });
    test.each([
        ['loads then goes quiet', [{ type: 'ready' }]],
        ['goes quiet after the tick', [{ type: 'ready' }, { type: 'interactive', on: true }, { type: 'interactive', on: false }]],
    ])('a check that %s gets the error and retry button back', async (_name, messages) => {
        await openLate();
        for (const message of messages) await captchaSays(message);
        expect(shown('email.captchaFailed')).toBe(false);
        await act(async () => { jest.advanceTimersByTime(30000); });
        expect(shown('email.captchaFailed')).toBe(true);
        expect(emailControl('email.securityRetry')).toBeDefined();
    });
    test('a box waiting for the tick never times out', async () => {
        await openLate();
        await captchaSays({ type: 'ready' });
        await captchaSays({ type: 'interactive', on: true });
        await act(async () => { jest.advanceTimersByTime(120000); });
        expect(shown('email.captchaFailed')).toBe(false);
        expect(shown('email.securityFirst')).toBe(true);
    });
    test('a finished check does not report a failure later', async () => {
        await openLate();
        await captchaSays({ type: 'ready' });
        await token();
        await act(async () => { jest.advanceTimersByTime(120000); });
        expect(shown('email.captchaFailed')).toBe(false);
        expect(shown('email.securityReady')).toBe(true);
    });
});
test.each(['google', 'apple', 'code'])('choosing %s drops a password sign-in that was still waiting for the check', async (choice) => {
    mockEmail.mockResolvedValue(undefined);
    mockOAuth.mockRejectedValue(new Error('cancelled'));
    mockApple.mockRejectedValue(new Error('cancelled'));
    await act(async () => root.render(<EmailAuth />));
    await act(async () => {
        emailControl('authGate.email').props.onChangeText('person@example.test');
        emailControl('email.passwordTitle').props.onChangeText('password123');
    });
    await act(async () => emailControl('email.signInCta').props.onPress());
    const other = choice === 'code' ? emailControl('email.codeCta') : root.container.queryAll(n => n.props.testID === choice)[0];
    await act(async () => other.props.onPress());
    await token();
    expect(mockEmail).not.toHaveBeenCalled();
});
