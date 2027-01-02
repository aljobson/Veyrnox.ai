import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { TRIAL_REMINDER_LEAD_MS, reminderPossible, syncTrialReminder, trialReminderStep } from '../src/billing/trialReminder';
import { setLocaleFromDevice } from '../src/lib/i18n';
import { trialReminderRouteFromPush } from '../src/lib/push';

jest.mock('expo-notifications', () => ({
    SchedulableTriggerInputTypes: { DATE: 'date' },
    AndroidImportance: { DEFAULT: 5 },
    getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(), setNotificationChannelAsync: jest.fn(async () => null),
    scheduleNotificationAsync: jest.fn(async () => 'id'), cancelScheduledNotificationAsync: jest.fn(async () => undefined),
}));
const port = jest.mocked(Notifications);
const HOUR = 3_600_000;
const NOW = Date.parse('2027-01-02T10:00:00Z');
const info = (entry: Record<string, unknown> | null, key = 'generation', account = 'account-a') => ({ originalAppUserId: account, entitlements: { active: entry ? { [key]: { isActive: true, ...entry } } : {} } }) as never;
const trial = (hours = 72, extra: Record<string, unknown> = {}) => info({ periodType: 'TRIAL', willRenew: true, expirationDate: new Date(NOW + hours * HOUR).toISOString(), ...extra });
const permission = (granted: boolean, canAskAgain = true) => ({ granted, canAskAgain, status: granted ? 'granted' : canAskAgain ? 'undetermined' : 'denied', expires: 'never' }) as never;

beforeEach(() => {
    jest.clearAllMocks();
    setLocaleFromDevice(['en-GB']);
    port.getPermissionsAsync.mockResolvedValue(permission(true));
    port.requestPermissionsAsync.mockResolvedValue(permission(true));
});

test('a three-day trial is reminded two days before it ends, which is a day after it starts', () => {
    expect(TRIAL_REMINDER_LEAD_MS).toBe(48 * HOUR);
    expect(trialReminderStep(trial(), 'generation', NOW)).toEqual({ kind: 'schedule', at: NOW + 24 * HOUR, endsAt: NOW + 72 * HOUR });
});

test.each([
    ['the person already stopped the renewal', trial(72, { willRenew: false }), 'cancel'],
    ['the plan is paid', info({ periodType: 'NORMAL', willRenew: true, expirationDate: new Date(NOW + 72 * HOUR).toISOString() }), 'cancel'],
    ['this account has no plan any more', info(null), 'cancel'],
    ['the reminder time has passed', trial(40), 'keep'],
    ['the trial is a shortened test one', trial(0.05), 'keep'],
    ['the end date cannot be read', trial(72, { expirationDate: 'soon' }), 'keep'],
    ['there is no record', null, 'keep'],
])('no new reminder when %s', (_why, record, kind) => {
    expect(trialReminderStep(record, 'generation', NOW)).toEqual({ kind });
});

test('the reminder names the end date and how to avoid the charge, and is replaced rather than repeated', async () => {
    await syncTrialReminder(trial(), false, NOW);
    await syncTrialReminder(trial(), false, NOW);
    expect(port.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    const [first, second] = port.scheduleNotificationAsync.mock.calls.map(([request]) => request);
    expect(first.identifier).toBe('veyrnox-trial-reminder-generation-account-a');
    expect(second.identifier).toBe(first.identifier);
    expect(first.trigger).toMatchObject({ type: 'date', date: new Date(NOW + 24 * HOUR) });
    expect(first.content.body).toContain('5 January');
    expect(first.content.body).toMatch(/cancel/i);
    expect(port.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('two reads of the same new trial ask once', async () => {
    port.getPermissionsAsync.mockResolvedValue(permission(false));
    await Promise.all([syncTrialReminder(trial(), true, NOW), syncTrialReminder(trial(), true, NOW)]);
    expect(port.requestPermissionsAsync).toHaveBeenCalledTimes(1);
});

test('only a trial that just started asks for notifications', async () => {
    port.getPermissionsAsync.mockResolvedValue(permission(false));
    await syncTrialReminder(trial(), false, NOW);
    expect(port.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(port.scheduleNotificationAsync).not.toHaveBeenCalled();
    await syncTrialReminder(trial(), true, NOW);
    expect(port.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(port.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
});

test('a refusal, or a phone that cannot ask again, sets no reminder', async () => {
    port.getPermissionsAsync.mockResolvedValue(permission(false));
    port.requestPermissionsAsync.mockResolvedValue(permission(false, false));
    await syncTrialReminder(trial(), true, NOW);
    port.getPermissionsAsync.mockResolvedValue(permission(false, false));
    await syncTrialReminder(trial(), true, NOW);
    expect(port.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(port.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test('a paid plan or a trial too short to remind never asks for notifications', async () => {
    port.getPermissionsAsync.mockResolvedValue(permission(false));
    await syncTrialReminder(info({ periodType: 'NORMAL', willRenew: true }), true, NOW);
    await syncTrialReminder(trial(0.05), true, NOW);
    expect(port.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('stopping the renewal takes the reminder away', async () => {
    await syncTrialReminder(trial(72, { willRenew: false }), false, NOW);
    expect(port.cancelScheduledNotificationAsync).toHaveBeenCalledWith('veyrnox-trial-reminder-generation-account-a');
    expect(port.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test.each([
    ['a paid plan', { periodType: 'NORMAL', willRenew: true }],
    ['a trial of its own', { periodType: 'TRIAL', willRenew: true, expirationDate: new Date(NOW + 71 * HOUR).toISOString() }],
    ['no plan', null],
])('a second account on the phone with %s leaves the first one\u2019s reminder alone', async (_what, entry) => {
    await syncTrialReminder(trial(), false, NOW);
    port.cancelScheduledNotificationAsync.mockClear(); port.scheduleNotificationAsync.mockClear();
    await syncTrialReminder(info(entry, 'generation', 'account-b'), false, NOW);
    const touched = [...port.cancelScheduledNotificationAsync.mock.calls.map(([id]) => id), ...port.scheduleNotificationAsync.mock.calls.map(([request]) => request.identifier)];
    expect(touched.length).toBeGreaterThan(0);
    for (const id of touched) expect(id).toMatch(/-account-b$/);
});

test('a record that names no account touches nothing', async () => {
    await syncTrialReminder(info({ periodType: 'NORMAL' }, 'generation', ''), true, NOW);
    expect(port.cancelScheduledNotificationAsync).not.toHaveBeenCalled();
    expect(port.scheduleNotificationAsync).not.toHaveBeenCalled();
});

test('on Android the channel exists before the phone is asked', async () => {
    const os = Platform.OS; Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    try {
        port.getPermissionsAsync.mockResolvedValue(permission(false));
        await syncTrialReminder(trial(), true, NOW);
        expect(port.setNotificationChannelAsync.mock.invocationCallOrder[0]).toBeLessThan(port.requestPermissionsAsync.mock.invocationCallOrder[0]);
        expect(port.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    } finally { Object.defineProperty(Platform, 'OS', { configurable: true, get: () => os }); }
});

test('a Publish trial has its own reminder', async () => {
    await syncTrialReminder(info({ periodType: 'TRIAL', willRenew: true, expirationDate: new Date(NOW + 72 * HOUR).toISOString() }, 'publish'), false, NOW);
    expect(port.scheduleNotificationAsync.mock.calls.map(([request]) => request.identifier)).toEqual(['veyrnox-trial-reminder-publish-account-a']);
});

test('a phone that refuses never turns a finished purchase into a failure', async () => {
    port.getPermissionsAsync.mockRejectedValue(new Error('no native module'));
    await expect(syncTrialReminder(trial(), true, NOW)).resolves.toBeUndefined();
    await expect(reminderPossible()).resolves.toBe(false);
});

test.each([[true, true, true], [false, true, true], [false, false, false]])('granted %s, can ask %s: a reminder can be promised %s', async (granted, canAsk, possible) => {
    port.getPermissionsAsync.mockResolvedValue(permission(granted, canAsk));
    await expect(reminderPossible()).resolves.toBe(possible);
});

test('tapping the reminder opens Credits, where the plan is managed', () => {
    expect(trialReminderRouteFromPush({ type: 'trial-reminder' })).toBe('/credits');
    expect(trialReminderRouteFromPush({ type: 'something-else' })).toBeNull();
});
