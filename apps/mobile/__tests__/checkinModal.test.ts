import { setFirstRunPending } from '../src/lib/firstRunPending';
import { act, createElement } from 'react';
import * as ReactNative from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { CheckInModal } from '../src/components/CheckInModal';
import { ApiError } from '../src/lib/api';
import { peekCheckin, requestCheckinOpen } from '../src/lib/checkinEntry';
import { appStorage, bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';

let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath }));
const mockRequest = jest.fn();
const mockApi = { request: mockRequest, getBalance: async () => ({ balance: 11, free_credits: 10, free_expires_at: null }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn' }) }));
let mockBilling = { generationConfirmed: false, publishConfirmed: false };
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
void [ReactNative.Modal, ReactNative.ScrollView, ReactNative.Text, ReactNative.Pressable];
const status = { ok: true, claimed_today: false, streak: 0, next_day: 1, next_credits: 1, rewards: [1,1,2,2,2,3] };
let root: Root;
let serial = 0;
const has = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
async function press(label: string) {
    const controls = root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label);
    expect(controls).toHaveLength(1);
    await act(async () => { controls[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
}
async function mount() { await act(async () => root.render(createElement(CheckInModal))); }
beforeEach(async () => {
    setFirstRunPending(false); mockPath = '/'; mockBilling = { generationConfirmed: false, publishConfirmed: false };
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockRequest.mockReset(); mockRequest.mockResolvedValue(status);
    await wipeCache(); await bindCacheUser(`checkin-modal-${++serial}`);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); await wipeCache(); });
test('flag off renders no invitation', async () => {
    mockRequest.mockRejectedValue(new ApiError(404, 'not_found'));
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
});
test('a person without a paid plan sees nothing, and buying one shows the invitation the same day', async () => {
    mockRequest.mockResolvedValue({ ok: true, eligible: false });
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
    await mount(); expect(mockRequest).toHaveBeenCalledTimes(1);
    mockRequest.mockResolvedValue({ ...status, eligible: true });
    mockBilling = { generationConfirmed: true, publishConfirmed: false };
    await mount(); expect(has('Earn Credits by Checking In')).toBe(true);
    await mount(); expect(mockRequest).toHaveBeenCalledTimes(2);
});
test('a paying member whose plan is confirmed late is read only once', async () => {
    await mount();
    mockBilling = { generationConfirmed: false, publishConfirmed: true };
    await mount(); expect(has('Earn Credits by Checking In')).toBe(true);
    expect(mockRequest).toHaveBeenCalledTimes(1);
});
test('a claim refused because the plan has ended closes the invitation', async () => {
    await mount();
    mockRequest.mockRejectedValueOnce(new ApiError(403, 'membership_required'));
    await press('Check in'); expect(has('Earn Credits by Checking In')).toBe(false);
    expect(peekCheckin(getCacheUser())).toBeNull();
});
test('already-claimed status renders no invitation', async () => {
    mockRequest.mockResolvedValue({ ...status, claimed_today: true, streak: 1 });
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
    expect(mockRequest).toHaveBeenCalledTimes(1);
});
test('dismissal is remembered for this viewer and UTC date', async () => {
    await mount(); expect(has('Earn Credits by Checking In')).toBe(true);
    expect(has('Day 6+')).toBe(true);
    await press('Close');
    expect(await appStorage.get(`checkin.${getCacheUser()}`)).toBe(new Date().toISOString().slice(0,10));
    await act(async () => root.unmount()); root = createRoot();
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
});
test('BUSY permits a retry; a successful claim closes the modal at once', async () => {
    await mount();
    mockRequest.mockRejectedValueOnce(new ApiError(409, 'checkin_busy'));
    await press('Check in'); expect(has('Please try again in a moment.')).toBe(true);
    mockRequest.mockResolvedValueOnce({ ok: true, already_claimed: false, streak: 1, day: 1, credits: 1, balance_after: 11 });
    await press('Check in');
    expect(root.container.queryAll(n => n.props.visible === true)).toHaveLength(0);
    expect(await appStorage.get(`checkin.${getCacheUser()}`)).toBe(new Date().toISOString().slice(0,10));
});
test('a previous UTC day dismissal does not suppress the next invitation', async () => {
    await appStorage.set(`checkin.${getCacheUser()}`, new Date(Date.now()-86400000).toISOString().slice(0,10));
    await mount(); expect(has('Earn Credits by Checking In')).toBe(true);
});

test.each([403, 404])('status %s does not poll or refetch on remount for this UTC day', async code => {
    // Start mid-morning UTC so the 30 minutes advanced below never cross into the next UTC day
    // (from a real clock after 23:30 UTC the day changed and the dialog rightly refetched).
    jest.useFakeTimers({ now: new Date('2026-06-15T09:00:00Z') });
    try {
        mockRequest.mockRejectedValue(new ApiError(code, code === 403 ? 'account_unavailable' : 'not_found'));
        await mount();
        await act(async () => { jest.advanceTimersByTime(30 * 60_000); });
        expect(mockRequest).toHaveBeenCalledTimes(1);
        await act(async () => root.unmount()); root = createRoot();
        await mount(); expect(mockRequest).toHaveBeenCalledTimes(1);
        expect(has('Earn Credits by Checking In')).toBe(false);
    } finally { jest.useRealTimers(); }
});
test('account_unavailable on claim hides the modal and suppresses further status reads', async () => {
    await mount();
    mockRequest.mockRejectedValueOnce(new ApiError(403, 'account_unavailable'));
    await press('Check in'); expect(has('Earn Credits by Checking In')).toBe(false);
    await act(async () => root.unmount()); root = createRoot();
    await mount(); expect(mockRequest).toHaveBeenCalledTimes(2);
});

test.each([undefined, null, {}, { ...status, rewards: null }, { ...status, rewards: [NaN] }])('bad status %p renders nothing', async body => {
    mockRequest.mockResolvedValue(body);
    await mount(); expect(root.container.children).toHaveLength(0);
});
test('malformed claim does not mark today claimed or show an earned amount', async () => {
    await mount(); mockRequest.mockResolvedValueOnce({ balance_after: 11 });
    await press('Check in');
    expect(has('Claimed today')).toBe(false);
    expect(has('You earned 1 credit.')).toBe(false);
    expect(root.container.queryAll(n => n.props.accessibilityLabel === 'Check in')).toHaveLength(1);
});

test('wins waits for the open check-in modal and acknowledges its milestone only after display', async () => {
    const { createWinsCoordinator } = require('../src/lib/yourWinsCelebrations');
    const { checkinDialogOpen, onCheckinVisibilityChange } = require('../src/lib/checkinVisibility');
    const events: import('../src/lib/veyMotion').CelebrationEvent[] = [];
    let seen: string[] = [];
    const coordinator = createWinsCoordinator({ owner: getCacheUser, busy: () => events.length > 0,
        read: async () => seen, write: async (_: string, value: string[]) => { seen = value; },
        emit: (event: import('../src/lib/veyMotion').CelebrationEvent) => { events.push(event); return true; },
    });
    const off = onCheckinVisibilityChange(() => { if (!checkinDialogOpen()) void coordinator.recheck(); });
    try {
        await mount(); expect(checkinDialogOpen()).toBe(true);
        await coordinator.update(getCacheUser(), { milestones: [{ key: 'creations_10', reached_at: '2026-10-20', progress: 10, target: 10 }] });
        expect(events).toHaveLength(0); expect(seen).toEqual([]);
        await press('Close'); await coordinator.recheck();
        expect(checkinDialogOpen()).toBe(false); expect(events).toHaveLength(1); expect(seen).toEqual([]);
        events[0].onShown(); expect(seen).toEqual(['creations_10']); events[0].onDone();
    } finally { off(); coordinator.clear(); }
});

test('reopening after today is claimed shows "Claimed today" once and no tappable claim button', async () => {
    mockRequest.mockResolvedValue({ ...status, claimed_today: true, streak: 2, next_day: 3 });
    await mount();
    await act(async () => { requestCheckinOpen(); });
    expect(has('Earn Credits by Checking In')).toBe(true);
    expect(root.container.queryAll(n => n.children.includes('Claimed today') && typeof n.children[0] === 'string')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === 'Check in')).toHaveLength(0);
    await press('Close');
});

test('the invitation does not interrupt a file browser; it waits for Explore or Credits', async () => {
    mockPath = '/library';
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
    mockPath = '/credits';
    await act(async () => root.render(createElement(CheckInModal)));
    expect(has('Earn Credits by Checking In')).toBe(true);
});
test('an explicit request still opens it on any screen', async () => {
    mockPath = '/library';
    await mount(); expect(has('Earn Credits by Checking In')).toBe(false);
    await act(async () => { requestCheckinOpen(); });
    expect(has('Earn Credits by Checking In')).toBe(true);
});
