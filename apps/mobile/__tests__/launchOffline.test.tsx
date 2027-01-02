import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import { LaunchOfflineGate, LAUNCH_RETRY_MS, RETRY_FEEDBACK_MS } from '../src/components/LaunchOfflineGate';
import { AuthError, refreshSession } from '../src/lib/auth/supabaseAuth';
import { clearRefreshToken, readRefreshToken, SessionReadError } from '../src/lib/auth/sessionStore';
import { wipeCache } from '../src/lib/appCache';
import { t } from '../src/lib/i18n';
import { buttons, press, textOf } from './publishDepthTestHelpers';

let mockSegments: string[] = [];
let mockPathname = '/';
jest.mock('expo-router', () => ({ useSegments: () => mockSegments, usePathname: () => mockPathname, SplashScreen: { hide: jest.fn(), preventAutoHideAsync: async () => {} } }));
jest.mock('../src/lib/crash', () => ({ captureIssue: jest.fn() }));
jest.mock('expo-apple-authentication', () => ({ isAvailableAsync: jest.fn(async () => false) }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ setEditorMediaOwner: jest.fn(async () => {}), hasEditorFiles: () => false }));
jest.mock('../src/lib/cinemaUploadStore', () => ({ setOwner: jest.fn(async () => {}) }));
jest.mock('../src/lib/oddlingsAccountStore', () => ({ claimLegacyOddlings: jest.fn(async () => {}) }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { setUser: jest.fn(), forget: jest.fn(async () => {}), ensure: jest.fn(async () => {}) } }));
jest.mock('../src/lib/cinemaProgress', () => ({ cinemaProgressIdentity: { setUser: jest.fn() } }));
jest.mock('../src/lib/auth/sessionStore', () => ({ ...jest.requireActual('../src/lib/auth/sessionStore'), readRefreshToken: jest.fn(), writeRefreshToken: jest.fn(async () => {}), clearRefreshToken: jest.fn(async () => {}) }));
jest.mock('../src/lib/auth/supabaseAuth', () => ({ ...jest.requireActual('../src/lib/auth/supabaseAuth'), refreshSession: jest.fn(), revokeSession: jest.fn(async () => {}) }));
jest.mock('../src/lib/appCache', () => ({ createFileStorage: jest.requireActual('../src/lib/appCache').createFileStorage, userIdFromToken: (token: string) => token, bindCacheUser: jest.fn(async () => {}),
    wipeCache: jest.fn(async () => {}), clearExportFiles: jest.fn(), getCacheUser: () => undefined, subscribeCacheUser: () => () => {}, userDocStorage: { keys: async () => [] },
    appStorage: { get: async () => null, set: async () => {}, remove: async () => {}, keys: async () => [] } }));
void [RN.View, RN.Text, RN.Pressable, RN.StyleSheet, RN.ActivityIndicator];

const session = { accessToken: '11111111-1111-4111-8111-111111111111', refreshToken: 'next', expiresAt: Date.now() + 3_600_000 };
const offline = () => new AuthError(0, 'network');
let root: Root, auth: ReturnType<typeof useAuth>, foreground: (state: RN.AppStateStatus) => void;
function Probe() { auth = useAuth(); return <RN.Text>app</RN.Text>; }
const shown = () => textOf(root.container).includes(t('net.launchTitle'));
const start = async () => { await act(async () => root.render(<AuthProvider><LaunchOfflineGate><Probe /></LaunchOfflineGate></AuthProvider>)); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); jest.clearAllMocks();
    mockSegments = []; mockPathname = '/';
    jest.mocked(readRefreshToken).mockReset().mockResolvedValue('saved');
    jest.mocked(refreshSession).mockReset();
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, listener) => { foreground = listener as typeof foreground; return { remove: jest.fn() } as any; });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

test.each([0, 408, 429, 503])('a saved sign-in that cannot be refreshed (%i) is not shown as signed out', async status => {
    jest.mocked(refreshSession).mockRejectedValue(new AuthError(status, 'unavailable'));
    await start();
    expect(auth.status).toBe('loading'); expect(auth.launchBlocked).toBe(true); expect(shown()).toBe(true);
    expect(clearRefreshToken).not.toHaveBeenCalled(); expect(wipeCache).not.toHaveBeenCalled();
});

test('Try again signs the person in once the connection is back', async () => {
    jest.mocked(refreshSession).mockRejectedValueOnce(offline()).mockResolvedValue(session);
    await start();
    await press(root, t('acct.mfa.retry'));
    expect(auth.status).toBe('signedIn'); expect(auth.launchBlocked).toBe(false); expect(shown()).toBe(false);
});

test('a Try again that fails is seen and heard, every time', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    jest.mocked(refreshSession).mockRejectedValue(offline());
    await start(); expect(announce).not.toHaveBeenCalled();
    for (const tries of [1, 2]) {
        await press(root, t('acct.mfa.retry'));
        expect(buttons(root, t('common.loading'))).toHaveLength(1);
        await act(async () => { await jest.advanceTimersByTimeAsync(RETRY_FEEDBACK_MS); });
        expect(buttons(root, t('acct.mfa.retry'))).toHaveLength(1);
        expect(announce).toHaveBeenCalledTimes(tries);
    }
});

test('it also retries by itself on a timer and when the app comes back to the front', async () => {
    jest.mocked(refreshSession).mockRejectedValue(offline());
    await start(); expect(refreshSession).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(LAUNCH_RETRY_MS); });
    expect(refreshSession).toHaveBeenCalledTimes(2); expect(shown()).toBe(true);
    await act(async () => foreground('background')); expect(refreshSession).toHaveBeenCalledTimes(2);
    jest.mocked(refreshSession).mockResolvedValue(session);
    await act(async () => foreground('active'));
    expect(auth.status).toBe('signedIn'); expect(shown()).toBe(false);
});

test('a rejected token still signs out', async () => {
    jest.mocked(refreshSession).mockRejectedValue(new AuthError(400, 'refresh_token_not_found'));
    await start();
    expect(auth.status).toBe('signedOut'); expect(auth.launchBlocked).toBe(false); expect(shown()).toBe(false);
});

test('a retry that finds the token rejected goes to sign-in', async () => {
    jest.mocked(refreshSession).mockRejectedValueOnce(offline()).mockRejectedValue(new AuthError(400, 'refresh_token_not_found'));
    await start(); await press(root, t('acct.mfa.retry'));
    expect(auth.status).toBe('signedOut'); expect(shown()).toBe(false);
});

test('without a saved sign-in, no connection still opens the sign-in page', async () => {
    jest.mocked(readRefreshToken).mockResolvedValue(null);
    await start();
    expect(auth.status).toBe('signedOut'); expect(shown()).toBe(false); expect(refreshSession).not.toHaveBeenCalled();
});

test('an unreadable credential store never claims the person is signed in', async () => {
    jest.mocked(readRefreshToken).mockRejectedValue(new SessionReadError());
    await start();
    await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
    expect(auth.status).toBe('signedOut'); expect(shown()).toBe(false);
});

test('a credential store that fails on a retry keeps the sign-in it already found', async () => {
    jest.mocked(refreshSession).mockRejectedValueOnce(offline()).mockResolvedValue(session);
    const failed = new SessionReadError();
    jest.mocked(readRefreshToken).mockResolvedValueOnce('saved').mockRejectedValueOnce(failed).mockRejectedValueOnce(failed).mockRejectedValueOnce(failed);
    await start();
    await act(async () => { await jest.advanceTimersByTimeAsync(LAUNCH_RETRY_MS); });
    await act(async () => { await jest.advanceTimersByTimeAsync(1_000); });
    expect(readRefreshToken).toHaveBeenCalledTimes(4);
    expect(auth.status).toBe('loading'); expect(shown()).toBe(true);
    await act(async () => { await jest.advanceTimersByTimeAsync(LAUNCH_RETRY_MS); });
    expect(auth.status).toBe('signedIn'); expect(shown()).toBe(false);
});

test('the person can leave the blocked launch by signing out', async () => {
    jest.mocked(refreshSession).mockRejectedValue(offline());
    const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => {});
    await start(); expect(buttons(root, t('public.account.signOut'))).toHaveLength(1);
    await press(root, t('public.account.signOut'));
    await act(async () => { alert.mock.calls[0][2]!.find(button => button.style === 'destructive')!.onPress!(); });
    expect(auth.status).toBe('signedOut'); expect(clearRefreshToken).toHaveBeenCalled(); expect(shown()).toBe(false);
});

test('a retry during sign-out does not open sign-in before the phone is cleared', async () => {
    jest.mocked(refreshSession).mockRejectedValue(offline());
    let cleared!: () => void;
    jest.mocked(wipeCache).mockImplementationOnce(() => new Promise(resolve => { cleared = resolve; }));
    await start();
    let signOut!: Promise<void>;
    await act(async () => { signOut = auth.signOut(); });
    await act(async () => foreground('active'));
    expect(auth.status).toBe('loading');
    await act(async () => { cleared(); await signOut; });
    expect(auth.status).toBe('signedOut'); expect(clearRefreshToken).toHaveBeenCalled();
});

test.each([[['editorial', '[id]'], '/editorial/one'], [['music', '[slug]'], '/music/song']])('a public page %j stays readable', async (segments, pathname) => {
    mockSegments = segments; mockPathname = pathname;
    jest.mocked(refreshSession).mockRejectedValue(offline());
    await start();
    expect(auth.launchBlocked).toBe(true); expect(shown()).toBe(false);
});
