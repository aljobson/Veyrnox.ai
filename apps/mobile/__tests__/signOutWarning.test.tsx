import { Alert } from 'react-native';
import { confirmSignOut, phoneOnlyWorkWarning } from '../src/lib/confirmSignOut';
import { t } from '../src/lib/i18n';

const mockKeys = jest.fn(async (): Promise<string[]> => []);
jest.mock('../src/lib/appCache', () => ({ userDocStorage: { keys: () => mockKeys() } }));
const owner = '11111111-1111-4111-8111-111111111111';
let alert: jest.SpyInstance;
beforeEach(() => { mockKeys.mockReset().mockResolvedValue([]); alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {}); });
afterEach(() => alert.mockRestore());

test.each([
    `veyrnox:canvas:v2:${owner}`, `private-post-v1.${owner}.brand.draft`, `editor.draft.v1:${owner}`, `editor-device-media.${owner}.project`,
    `smart-cut.setup.v1:${owner}`, 'oddlings.v1', `instrument-takes.${owner}`, `song-idea-${owner}`, `music-video-draft.${owner}`, 'a-kind-added-later',
])('work kept in %s is named before sign-out deletes it', async key => {
    mockKeys.mockResolvedValue([key]);
    await confirmSignOut(jest.fn());
    expect(alert).toHaveBeenCalledWith(t('account.signOutConfirm'), t('account.signOutLoses'), expect.any(Array));
});

test.each([
    [[]], [[`editor.cloud-sync.v1:${owner}`]], [[`editor.cloud-sync.v2:${owner}.${owner}`]],
    [[`editor.export.preferences.v1:${owner}`, `editor.export.preferences.phone.v1:${owner}`, `editor-asset-packs.${owner}`, `editor-server-export.${owner}.project`, `veyrnox.audio.queue.v2.${owner}`]],
])('settings and download records alone give no warning: %j', async keys => {
    mockKeys.mockResolvedValue(keys);
    expect(await phoneOnlyWorkWarning()).toBeUndefined();
});

test('storage that cannot be read warns rather than staying silent', async () => {
    mockKeys.mockRejectedValue(new Error('disk'));
    expect(await phoneOnlyWorkWarning()).toBe(t('account.signOutLoses'));
});

test('a second press while the phone is being read does not stack two questions', async () => {
    const signOut = jest.fn(async () => {});
    await Promise.all([confirmSignOut(signOut), confirmSignOut(signOut)]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
    alert.mock.calls[0][2].find((button: { style?: string }) => button.style === 'destructive').onPress();
    expect(signOut).toHaveBeenCalledTimes(1);
});
