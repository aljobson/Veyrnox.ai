import * as Notifications from 'expo-notifications';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { TrialReminderTaps } from '../src/push/TrialReminderTaps';

const mockPush = jest.fn();
const mockRouter = { push: mockPush };
let mockPushEnabled = false;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('../src/lib/push', () => Object.defineProperty({ ...jest.requireActual('../src/lib/push') }, 'PUSH_ENABLED', { get: () => mockPushEnabled }));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn(), getLastNotificationResponseAsync: jest.fn(async () => null), addNotificationResponseReceivedListener: jest.fn(), clearLastNotificationResponse: jest.fn() }));
const port = jest.mocked(Notifications);
const tap = (type: string, date = 1) => ({ notification: { date, request: { identifier: `id-${type}`, content: { data: { type } } } } }) as never;
let root: Root;
const remove = jest.fn();
const render = async (shown = true) => { await act(async () => root.render(<>{shown ? <TrialReminderTaps /> : null}</>)); };

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks(); mockPushEnabled = false;
    port.getLastNotificationResponseAsync.mockResolvedValue(null);
    port.addNotificationResponseReceivedListener.mockReturnValue({ remove } as never);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

test('with push off, tapping the trial reminder opens Credits, and no other notification leads anywhere', async () => {
    await render();
    const listener = port.addNotificationResponseReceivedListener.mock.calls[0][0];
    listener(tap('editor-export'));
    expect(mockPush).not.toHaveBeenCalled();
    listener(tap('trial-reminder'));
    expect(mockPush.mock.calls).toEqual([['/credits']]);
});

test('a tap that opened the app is followed once: not again after a new sign-in, nor after a reload', async () => {
    port.getLastNotificationResponseAsync.mockResolvedValue(tap('trial-reminder', 7));
    await render();
    port.addNotificationResponseReceivedListener.mock.calls[0][0](tap('trial-reminder', 7));
    expect(mockPush.mock.calls).toEqual([['/credits']]);
    expect(port.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
    await render(false);
    expect(remove).toHaveBeenCalled();
    await render();
    expect(mockPush).toHaveBeenCalledTimes(1);
});

test('with push on, the trial reminder still opens Credits and the push provider keeps its own rules for showing', async () => {
    mockPushEnabled = true;
    await render();
    expect(port.setNotificationHandler).not.toHaveBeenCalled();
    port.addNotificationResponseReceivedListener.mock.calls[0][0](tap('trial-reminder', 8));
    expect(mockPush.mock.calls).toEqual([['/credits']]);
});

// Opened any earlier, the launch screen's own move to Home replaces it (seen on the simulator, 2027-01-02).
test('the reminder is followed from inside the signed-in area, once its checks have passed', () => {
    const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
    const layout = readFileSync(`${__dirname}/../src/app/(app)/_layout.tsx`, 'utf8');
    const at = layout.indexOf('<TrialReminderTaps />');
    expect(at).toBeGreaterThan(layout.indexOf('<MfaGate'));
    expect(at).toBeLessThan(layout.indexOf('</MfaGate>'));
    expect(readFileSync(`${__dirname}/../src/push/PushProvider.tsx`, 'utf8')).not.toContain('TrialReminderTaps');
});

test('while the app is open only the trial reminder is shown', async () => {
    await render();
    const { handleNotification } = port.setNotificationHandler.mock.calls[0][0] as { handleNotification: (n: never) => Promise<{ shouldShowBanner: boolean }> };
    await expect(handleNotification({ request: { content: { data: { type: 'trial-reminder' } } } } as never)).resolves.toMatchObject({ shouldShowBanner: true });
    await expect(handleNotification({ request: { content: { data: { type: 'smart-cut' } } } } as never)).resolves.toMatchObject({ shouldShowBanner: false });
});

test('a client without the native module still starts', async () => {
    port.setNotificationHandler.mockImplementationOnce(() => { throw new Error('no native module'); });
    await expect(render()).resolves.toBeUndefined();
});
