import { act } from 'react';
import * as RN from 'react-native';
import * as Apple from 'expo-apple-authentication';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import DeleteAccount from '../src/app/(app)/delete-account';
import { signsInWithApple } from '../src/lib/appleDisconnect';
import { ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';

const token = (providers: string[]) => `h.${btoa(JSON.stringify({ sub: 'A', app_metadata: { providers } }))}.s`;
const mockRequest = jest.fn();
let mockAccess = '', mockNative = true, mockCurrent = true, mockOwner: string | null = null;
const mockErased = jest.fn(async (_what: string, _owner: string) => {});
const mockSignOut = jest.fn(async () => {});
const mockAuth = {
    api: { request: mockRequest }, signOut: mockSignOut, sessionGeneration: () => 1,
    beginSessionTask: () => ({ gen: 1, current: () => mockCurrent }), getAccessToken: async () => mockAccess,
    get appleNativeAvailable() { return mockNative; },
};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('expo-apple-authentication', () => ({ signInAsync: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner, subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/beatNative/eraseLocal', () => ({ eraseLocalBeats: (owner: string) => mockErased('beats', owner) }));
jest.mock('../src/lib/music/video/pressStorage', () => ({ forgetVideoPresses: (owner: string) => mockErased('video presses', owner) }));
jest.mock('../src/lib/music/orderStore', () => ({ forgetOrders: (owner: string) => mockErased('song orders', owner) }));
jest.mock('../src/lib/projectSyncPreference', () => ({ eraseProjectSyncChoices: (owner: string) => mockErased('project choices', owner) }));
void [RN.ActivityIndicator, RN.ScrollView, RN.Pressable, RN.Text, RN.TextInput, RN.View];

let root: Root, alert: jest.SpyInstance;
const textOf = (node: TestInstance): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const deletions = () => mockRequest.mock.calls.filter(([, init]) => init.method === 'DELETE').map(([, init]) => JSON.parse(init.body));
async function tapDelete() {
    const input = root.container.queryAll((n) => !!n.props.onChangeText)[0]!;
    await act(async () => input.props.onChangeText('DELETE'));
    const button = root.container.queryAll((n) => n.props.accessibilityRole === 'button' && textOf(n) === String(t('deleteaccount.deletemyaccount')))[0]!;
    await act(async () => { (button.props.onPress ?? button.props.onClick)(); });
}
beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockAccess = token(['apple']); mockNative = true; mockCurrent = true; mockOwner = null;
    alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => {});
    mockRequest.mockImplementation(async (_path, init) => (init.method === 'POST'
        ? { eligible: true, forfeit: { credits: 0, free_credits: 0 }, confirmation_token: 'tok' }
        : { deleted: true, apple_revoked: true }));
    jest.mocked(Apple.signInAsync).mockResolvedValue({ authorizationCode: 'apple-code' } as Apple.AppleAuthenticationCredential);
    root = createRoot();
    await act(async () => root.render(<DeleteAccount />));
});
afterEach(async () => { await act(async () => root.unmount()); });

test('an Apple user confirms with Apple and the code goes with the deletion', async () => {
    await tapDelete();
    expect(deletions()).toEqual([{ confirmation_token: 'tok', apple_authorization_code: 'apple-code' }]);
    expect(alert).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalled();
});

test('closing the Apple sheet keeps the account; the next tap deletes without Apple and says how to disconnect', async () => {
    jest.mocked(Apple.signInAsync).mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    mockRequest.mockImplementation(async (_path, init) => (init.method === 'POST'
        ? { eligible: true, forfeit: {}, confirmation_token: 'tok' } : { deleted: true }));
    await tapDelete();
    expect(deletions()).toEqual([]);
    expect(textOf(root.container)).toContain(String(t('deleteaccount.appleClosed')));
    await tapDelete();
    expect(Apple.signInAsync).toHaveBeenCalledTimes(1);
    expect(deletions()).toEqual([{ confirmation_token: 'tok' }]);
    expect(alert).toHaveBeenCalledWith(t('deleteaccount.appleManualTitle'), t('deleteaccount.appleManual'));
});

test('once the data is erased, closing the Apple sheet on the retry finishes the deletion', async () => {
    let sends = 0;
    mockRequest.mockImplementation(async (_path, init) => {
        if (init.method === 'POST') return { eligible: true, forfeit: {}, confirmation_token: 'tok' };
        sends += 1;
        if (sends === 1) throw new ApiError(502, 'deletion_incomplete');
        return { deleted: true, replayed: true };
    });
    await tapDelete();
    expect(textOf(root.container)).toContain(String(t('deleteaccount.yourdataiserasedbutfinishingtook')));
    jest.mocked(Apple.signInAsync).mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    await tapDelete();
    expect(textOf(root.container)).not.toContain(String(t('deleteaccount.appleClosed')));
    expect(deletions()).toEqual([{ confirmation_token: 'tok', apple_authorization_code: 'apple-code' }, { confirmation_token: 'tok' }]);
    expect(mockSignOut).toHaveBeenCalled();
});

test('Apple failing to answer never stops the deletion', async () => {
    jest.mocked(Apple.signInAsync).mockRejectedValue({ code: 'ERR_REQUEST_FAILED' });
    mockRequest.mockResolvedValue({ deleted: true });
    await tapDelete();
    expect(deletions()).toEqual([{ confirmation_token: 'tok' }]);
    expect(alert).toHaveBeenCalledTimes(1);
});

test('a phone without native Apple sign-in deletes and shows the manual step', async () => {
    mockNative = false;
    await act(async () => root.render(<DeleteAccount key="no-native" />));
    mockRequest.mockResolvedValue({ deleted: true });
    await tapDelete();
    expect(Apple.signInAsync).not.toHaveBeenCalled();
    expect(deletions()).toEqual([{ confirmation_token: 'tok' }]);
    expect(alert).toHaveBeenCalledTimes(1);
});

test('deleting the account also removes what this phone keeps for it', async () => {
    mockOwner = 'A'; await tapDelete();
    expect(mockErased.mock.calls).toEqual([['project choices', 'A'], ['beats', 'A'], ['video presses', 'A'], ['song orders', 'A']]);
});

test('someone who never used Apple is not asked about it', async () => {
    mockAccess = token(['email', 'google']);
    mockRequest.mockImplementation(async () => ({ deleted: true }));
    await tapDelete();
    expect(Apple.signInAsync).not.toHaveBeenCalled();
    expect(deletions()).toEqual([{ confirmation_token: 'tok' }]);
    expect(alert).not.toHaveBeenCalled();
});

test('an account switch while the Apple sheet is open deletes nothing', async () => {
    jest.mocked(Apple.signInAsync).mockImplementation(async () => { mockCurrent = false; return { authorizationCode: 'x' } as Apple.AppleAuthenticationCredential; });
    await tapDelete();
    expect(deletions()).toEqual([]);
});

test('a token that cannot be read is not an Apple user', () => {
    for (const value of [null, '', 'x', 'h.!!.s', `h.${btoa('{}')}.s`]) expect(signsInWithApple(value)).toBe(false);
});
