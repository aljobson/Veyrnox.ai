import { Platform } from 'react-native';
import { formatLocale, t } from '../lib/i18n';
import type { EntitlementKey } from './paidOffer';

// The stores send no reminder before a free trial turns into a paid plan, so the phone sets one of its own. It is
// decided only from the store's record of this account, and every failure is silent: a reminder is never worth a
// failed purchase. It needs no push service, so it works in a build with push switched off.

const HOUR_MS = 3_600_000;
/** Two days before the end of a 3-day trial: a day after it starts, and a day before the stores' last moment to cancel. */
export const TRIAL_REMINDER_LEAD_MS = 48 * HOUR_MS;
const CHANNEL = 'trial-reminder';
const KEYS: readonly EntitlementKey[] = ['generation', 'publish'];
// The store account is part of the name, so a second account on this phone never replaces or removes the first one's.
const reminderId = (account: string, key: EntitlementKey) => `veyrnox-trial-reminder-${key}-${account}`;

interface TrialEntry { readonly periodType?: unknown; readonly willRenew?: unknown; readonly expirationDate?: unknown }
interface TrialRecord { readonly originalAppUserId?: unknown; readonly entitlements?: { readonly active?: Readonly<Record<string, TrialEntry | undefined>> } | null }
export type TrialReminderStep = { kind: 'schedule'; at: number; endsAt: number } | { kind: 'cancel' } | { kind: 'keep' };

// Read when it is needed: a build or a development client without the native module still starts and still sells.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const notifications = () => require('expo-notifications') as typeof import('expo-notifications');

/** What the store's record asks for. Only a running trial that will renew is reminded; anything else needs none. */
export function trialReminderStep(info: TrialRecord | null | undefined, key: EntitlementKey, now: number): TrialReminderStep {
    const active = info?.entitlements?.active;
    if (!active) return { kind: 'keep' };
    const entry = active[key];
    if (entry?.periodType !== 'TRIAL' || entry.willRenew !== true) return { kind: 'cancel' };
    const endsAt = typeof entry.expirationDate === 'string' ? Date.parse(entry.expirationDate) : NaN;
    const at = endsAt - TRIAL_REMINDER_LEAD_MS;
    return Number.isFinite(at) && at > now ? { kind: 'schedule', at, endsAt } : { kind: 'keep' };
}

/** Whether the paywall may promise a reminder: notifications are on, or the phone can still ask. */
export async function reminderPossible(): Promise<boolean> {
    try {
        const permission = await notifications().getPermissionsAsync();
        return permission.granted || permission.canAskAgain;
    } catch { return false; }
}

// The purchase and the store's own update can report one new trial together; they share one question.
let asking: Promise<boolean> | null = null;

async function allowed(ask: boolean): Promise<boolean> {
    const { getPermissionsAsync, requestPermissionsAsync } = notifications();
    const permission = await getPermissionsAsync();
    if (permission.granted) return true;
    if (!ask || !permission.canAskAgain) return false;
    asking ??= requestPermissionsAsync().then(answer => answer.granted).finally(() => { asking = null; });
    return asking;
}

export const trialDate = (when: number): string => new Date(when).toLocaleDateString(formatLocale('en-GB'), { day: 'numeric', month: 'long' });

async function syncOne(id: string, step: TrialReminderStep, ask: boolean): Promise<void> {
    const port = notifications();
    if (step.kind === 'cancel') await port.cancelScheduledNotificationAsync(id);
    if (step.kind !== 'schedule') return;
    // Android asks for permission only once a channel exists.
    if (Platform.OS === 'android') await port.setNotificationChannelAsync(CHANNEL, { name: t('paywallOffer.trialTitle'), importance: port.AndroidImportance.DEFAULT });
    if (!(await allowed(ask))) return;
    await port.scheduleNotificationAsync({
        identifier: id,
        content: { title: t('paywallOffer.trialNoticeTitle'), body: t('paywallOffer.trialNoticeBody', { date: trialDate(step.endsAt) }), data: { type: 'trial-reminder' } },
        trigger: { type: port.SchedulableTriggerInputTypes.DATE, date: new Date(step.at), channelId: CHANNEL },
    });
}

/** `started` is true only when this record proves a purchase made on this phone, the one moment it may be asked. */
export async function syncTrialReminder(info: TrialRecord | null | undefined, started = false, now = Date.now()): Promise<void> {
    const account = info?.originalAppUserId;
    if (typeof account !== 'string' || !account) return;
    for (const key of KEYS) {
        // No notifications on this phone is no fault: the paywall promised a reminder only if they were allowed.
        await syncOne(reminderId(account, key), trialReminderStep(info, key, now), started).catch(() => undefined);
    }
}
