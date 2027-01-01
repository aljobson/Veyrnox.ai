import { act } from 'react';
import { Text } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { useAuth } from '../src/auth/AuthProvider';
import { MfaGate } from '../src/components/account/MfaGate';
import { MfaCard } from '../src/components/account/MfaCard';
import { fetchProfile, verifyFactor } from '../src/lib/auth/accountCalls';
import { AuthError } from '../src/lib/auth/supabaseAuth';
import { knownMfaEnrolment, markMfaCleared, rememberMfaEnrolment } from '../src/lib/mfaCheck';
import { t } from '../src/lib/i18n';
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }), { virtual: true });
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: jest.fn() }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(), verifyFactor: jest.fn() }));
jest.mock('../src/lib/mfaCheck', () => ({ knownMfaEnrolment: jest.fn(async () => true), rememberMfaEnrolment: jest.fn(), mfaClearedFor: () => false, markMfaCleared: jest.fn() }));
const mockReleaseSplash = jest.fn();
jest.mock('../src/lib/launchSplash', () => ({
    useReleaseLaunchSplash: (ready: boolean) => jest.requireActual<typeof import('react')>('react').useEffect(() => { if (ready) mockReleaseSplash(); }, [ready]),
}));
const jwt = (aal = 'aal1') => `h.${btoa(JSON.stringify({ sub: 'A', aal }))}.s`;
function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
let root: Root, gen: number, adopt: jest.Mock;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); gen = 1; root = createRoot();
    const tokens = jest.fn(async () => jwt());
    adopt = jest.fn(async (_s, expected) => { if (expected !== gen) throw new AuthError(401, 'account_changed'); });
    jest.mocked(useAuth).mockReturnValue({ status: 'signedIn', generation: gen, sessionGeneration: () => gen, getAccessToken: tokens,
        beginSessionTask: () => { const start = gen; return { gen: start, user: 'A', current: () => gen === start, tokens }; }, adoptSession: adopt } as any);
    jest.mocked(fetchProfile).mockResolvedValue({ email: 'a', provider: 'email', factors: [{ id: 'f', status: 'verified', friendlyName: 'auth' }] });
});
afterEach(async () => { await act(async () => root.unmount()); });
async function start(card: boolean) {
    await act(async () => root.render(card ? <MfaCard /> : <MfaGate><Text>Inside</Text></MfaGate>));
    const field = root.container.queryAll(n => n.props.onChangeText)[0]; await act(async () => field.props.onChangeText('123456'));
    const button = root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t(card ? 'acct.mfa.unlock' : 'acct.mfa.verify'))[0];
    await act(async () => button.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
}
test.each([false, true])('MFA ignores code verified after account changed (card=%s)', async card => {
    const gate = deferred<any>(); jest.mocked(verifyFactor).mockReturnValueOnce(gate.promise); await start(card);
    gen++; await act(async () => gate.resolve({ access_token: jwt('aal2'), refresh_token: 'r', expires_in: 3600 }));
    expect(adopt).not.toHaveBeenCalled(); expect(markMfaCleared).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes('Inside') || n.props.accessibilityRole === 'alert')).toHaveLength(0);
});
test('MfaGate rechecks after adoptSession resolves without rejecting a switch', async () => {
    jest.mocked(verifyFactor).mockResolvedValue({ access_token: jwt('aal2'), refresh_token: 'r', expires_in: 3600 } as any);
    const gate = deferred<void>(); adopt.mockImplementationOnce(async () => { await gate.promise; gen++; }); await start(false);
    await act(async () => gate.resolve()); expect(markMfaCleared).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes('Inside'))).toHaveLength(0);
});
describe('sign-in with a recovery code', () => {
    const press = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    const withApi = (request: jest.Mock) => jest.mocked(useAuth).mockReturnValue({ ...jest.mocked(useAuth)(), api: { request } } as any);
    async function enterRecoveryCode() {
        await act(async () => root.render(<MfaGate><Text>Inside</Text></MfaGate>));
        await press(t('authGate.mfa.recovery.useCode'));
        const field = root.container.queryAll(n => n.props.onChangeText)[0]; await act(async () => field.props.onChangeText('abcdefghjk'));
        await press(t('acct.mfa.verify'));
    }
    test('a used code that leaves no authenticator opens the app at aal1', async () => {
        const request = jest.fn(async () => ({ recovered: true })); withApi(request);
        jest.mocked(fetchProfile).mockResolvedValueOnce({ email: 'a', provider: 'email', factors: [{ id: 'f', status: 'verified', friendlyName: 'auth' }] })
            .mockResolvedValue({ email: 'a', provider: 'email', factors: [] });
        await enterRecoveryCode();
        expect(request).toHaveBeenCalledWith('/api/v1/mfa/recovery', expect.objectContaining({ body: JSON.stringify({ code: 'ABCDEFGHJK' }) }));
        expect(markMfaCleared).toHaveBeenCalled();
        expect(root.container.queryAll(n => n.children.includes('Inside')).length).toBeGreaterThan(0);
    });
    test('a code for an old authenticator keeps the prompt and says why', async () => {
        withApi(jest.fn(async () => ({ recovered: false, stale: true })));
        await enterRecoveryCode();
        expect(markMfaCleared).not.toHaveBeenCalled();
        expect(root.container.queryAll(n => n.children.includes(t('authGate.mfa.recovery.error.recovery_stale'))).length).toBeGreaterThan(0);
    });
    test('another authenticator remains: it is remembered and the form challenges that one', async () => {
        withApi(jest.fn(async () => ({ recovered: true })));
        jest.mocked(fetchProfile).mockResolvedValueOnce({ email: 'a', provider: 'email', factors: [{ id: 'old', status: 'verified', friendlyName: 'a' }] })
            .mockResolvedValue({ email: 'a', provider: 'email', factors: [{ id: 'other', status: 'verified', friendlyName: 'b' }] });
        await enterRecoveryCode();
        expect(rememberMfaEnrolment).toHaveBeenCalledWith('A', true);
        expect(rememberMfaEnrolment).not.toHaveBeenCalledWith('A', false);
        expect(markMfaCleared).not.toHaveBeenCalled();
        await press(t('authGate.mfa.recovery.useAuthenticator'));
        const field = root.container.queryAll(n => n.props.onChangeText)[0]; await act(async () => field.props.onChangeText('123456'));
        jest.mocked(verifyFactor).mockResolvedValue({ access_token: jwt('aal2'), refresh_token: 'r', expires_in: 3600 } as any);
        await press(t('acct.mfa.verify'));
        expect(jest.mocked(verifyFactor).mock.calls.at(-1)?.[1]).toBe('other');
    });
    test('profile unreadable after recovery: the saved enrolment answer is left alone', async () => {
        withApi(jest.fn(async () => ({ recovered: true })));
        jest.mocked(fetchProfile).mockResolvedValueOnce({ email: 'a', provider: 'email', factors: [{ id: 'old', status: 'verified', friendlyName: 'a' }] })
            .mockRejectedValue(new Error('offline'));
        await enterRecoveryCode();
        expect(rememberMfaEnrolment).not.toHaveBeenCalledWith('A', false);
        expect(markMfaCleared).toHaveBeenCalled();
    });
});


test.each([false, true])('launch splash waits for MFA check, then releases (challenge=%s)', async challenge => {
    const profile = deferred<any>();
    jest.mocked(fetchProfile).mockReturnValueOnce(profile.promise);
    await act(async () => root.render(<MfaGate><Text>Inside</Text></MfaGate>));
    expect(mockReleaseSplash).not.toHaveBeenCalled();
    await act(async () => profile.resolve({ email: 'a', provider: 'email', factors: challenge ? [{ id: 'f', status: 'verified', friendlyName: 'auth' }] : [] }));
    expect(mockReleaseSplash).toHaveBeenCalledTimes(1);
    expect(root.container.queryAll(n => n.children.includes(challenge ? t('acct.mfa.verify') : 'Inside')).length).toBeGreaterThan(0);
});

test('launch splash releases on an actionable MFA error', async () => {
    jest.mocked(fetchProfile).mockRejectedValueOnce(new Error('offline'));
    await act(async () => root.render(<MfaGate><Text>Inside</Text></MfaGate>));
    expect(mockReleaseSplash).toHaveBeenCalledTimes(1);
    expect(root.container.queryAll(n => n.children.includes(t('acct.mfa.unavailable'))).length).toBeGreaterThan(0);
});

describe('an account this phone last saw without an authenticator', () => {
    const inside = () => root.container.queryAll(n => n.children.includes('Inside')).length > 0;
    const open = () => act(async () => root.render(<MfaGate><Text>Inside</Text></MfaGate>));
    beforeEach(() => { jest.mocked(knownMfaEnrolment).mockResolvedValue(false); });
    afterEach(() => { jest.mocked(knownMfaEnrolment).mockResolvedValue(true); });

    test('opens without waiting for the server, and is not counted as checked until it answers', async () => {
        const profile = deferred<any>(); jest.mocked(fetchProfile).mockReturnValueOnce(profile.promise);
        await open();
        expect(inside()).toBe(true);
        expect(mockReleaseSplash).toHaveBeenCalledTimes(1);
        expect(markMfaCleared).not.toHaveBeenCalled();
        await act(async () => profile.resolve({ email: 'a', provider: 'email', factors: [] }));
        expect(inside()).toBe(true);
        expect(markMfaCleared).toHaveBeenCalledWith('A');
    });
    test('closes again and asks for the code when the server says it now has one', async () => {
        const profile = deferred<any>(); jest.mocked(fetchProfile).mockReturnValueOnce(profile.promise);
        await open();
        expect(inside()).toBe(true);
        await act(async () => profile.resolve({ email: 'a', provider: 'email', factors: [{ id: 'f', status: 'verified', friendlyName: 'auth' }] }));
        expect(inside()).toBe(false);
        expect(root.container.queryAll(n => n.children.includes(t('acct.mfa.verify'))).length).toBeGreaterThan(0);
        expect(rememberMfaEnrolment).toHaveBeenCalledWith('A', true);
        expect(markMfaCleared).not.toHaveBeenCalled();
    });
    test('a slow saved answer never opens an account the server has already stopped', async () => {
        const saved = deferred<boolean | null>(); jest.mocked(knownMfaEnrolment).mockReturnValue(saved.promise);
        await open();
        expect(inside()).toBe(false);
        await act(async () => saved.resolve(false));
        expect(inside()).toBe(false);
    });
    test('a saved answer for an account that has since changed opens nothing', async () => {
        const saved = deferred<boolean | null>(); jest.mocked(knownMfaEnrolment).mockReturnValue(saved.promise);
        jest.mocked(fetchProfile).mockReturnValueOnce(new Promise(() => {}));
        await open(); gen++;
        await act(async () => saved.resolve(false));
        expect(inside()).toBe(false);
    });
});
test.each([true, null])('an account with an authenticator, or never seen here, still waits for the server (saved=%s)', async known => {
    jest.mocked(knownMfaEnrolment).mockResolvedValueOnce(known);
    jest.mocked(fetchProfile).mockReturnValueOnce(new Promise(() => {}));
    await act(async () => root.render(<MfaGate><Text>Inside</Text></MfaGate>));
    expect(root.container.queryAll(n => n.children.includes('Inside'))).toHaveLength(0);
    expect(mockReleaseSplash).not.toHaveBeenCalled();
});
