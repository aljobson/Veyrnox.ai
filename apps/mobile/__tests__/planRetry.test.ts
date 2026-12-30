import { Platform } from 'react-native';
import { planRetryAt, planRetryDue, recheckPlan } from '../src/billing/planRetry';
import { blockingAttempt, loadPendingAttempts, PENDING_ATTEMPT_TTL_MS, recordPendingAttempt, resetPendingAttemptsForTests } from '../src/billing/pendingAttempts';
import { pendingPlanText } from '../src/components/paywall/pendingPlanText';
import { purchaseOutcomeText } from '../src/components/credits/PurchaseOutcomeState';
import { offerStatusText } from '../src/components/paywall/offerStatus';
import { APP_CATALOGS, formatLocale, t } from '../src/lib/i18n';
import en from '../src/lib/i18n/messages/en';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined) }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));

const STARTER = 'ai.veyrnox.generation.starter.monthly', LITE = 'ai.veyrnox.generation.lite.weekly', PUBLISH = 'ai.veyrnox.publish.monthly';
const START = Date.parse('2026-12-30T07:43:10Z');
let clock = START, saved: string | null = null;
const disk = { get: async () => saved, set: async (value: string) => { saved = value; } };
const restart = async () => { resetPendingAttemptsForTests(disk, () => clock); await loadPendingAttempts(); };
const record = (active: Record<string, unknown> = {}, verification = 'NOT_REQUESTED') =>
    ({ entitlements: { active, verification }, nonSubscriptionTransactions: [], activeSubscriptions: [] }) as any;
beforeEach(async () => { clock = START; saved = null; await restart(); await recordPendingAttempt('alice', STARTER, 'plan'); });
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

test('the retry time is a day after the purchase began, for every plan it blocks, and a restart does not move it', async () => {
    clock += 60_000; await restart();
    expect(planRetryAt('alice', STARTER)).toBe(START + PENDING_ATTEMPT_TTL_MS);
    expect(planRetryAt('alice', LITE)).toBe(START + PENDING_ATTEMPT_TTL_MS);
    expect(planRetryAt('alice', PUBLISH)).toBeNull();
    expect(planRetryAt('bob', STARTER)).toBeNull();
});
test('a pack has no retry time: it never unlocks by the clock', async () => {
    await recordPendingAttempt('alice', 'ai.veyrnox.credits.100', 'pack');
    expect(planRetryAt('alice', 'ai.veyrnox.credits.100')).toBeNull();
});
test('an unreadable ledger has no retry time', async () => {
    saved = '{broken'; resetPendingAttemptsForTests(disk, () => clock); await loadPendingAttempts();
    expect(planRetryAt('alice', STARTER)).toBeNull(); expect(planRetryDue('alice', STARTER)).toBe(false);
});
test('Android gets no retry time', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(planRetryAt('alice', STARTER)).toBeNull();
});
test('before the retry time a clean record releases nothing', async () => {
    clock = START + PENDING_ATTEMPT_TTL_MS;
    expect(planRetryDue('alice', STARTER)).toBe(false);
    await recheckPlan('alice', STARTER, async () => record(), () => true);
    expect(blockingAttempt('alice', STARTER)).not.toBeNull();
});
test('after it a live record without a plan releases the attempt', async () => {
    clock = START + PENDING_ATTEMPT_TTL_MS + 1;
    expect(planRetryDue('alice', LITE)).toBe(true);
    expect((await recheckPlan('alice', LITE, async () => record(), () => true)).free).toBe(true);
    expect(blockingAttempt('alice', STARTER)).toBeNull();
});
test.each([[STARTER], ['ai.veyrnox.generation.plus.annual']])('after it an active plan (%s) in the family is never bought over', async productIdentifier => {
    clock = START + PENDING_ATTEMPT_TTL_MS + 1;
    const checked = await recheckPlan('alice', STARTER, async () => record({ generation: { isActive: true, productIdentifier } }), () => true);
    expect(checked.free).toBe(false); expect(checked.info).not.toBeNull();
});
test.each<[string, () => Promise<any>]>([
    ['cannot be read', async () => { throw new Error('offline'); }],
    ['was worked out offline', async () => record({}, 'VERIFIED_ON_DEVICE')],
    ['failed its check', async () => record({}, 'FAILED')],
])('after it a record that %s keeps the plan locked', async (_name, read) => {
    clock = START + PENDING_ATTEMPT_TTL_MS + 1;
    expect(await recheckPlan('alice', STARTER, read, () => true)).toEqual({ free: false, info: null });
    expect(blockingAttempt('alice', STARTER)).not.toBeNull();
});
test('an account change while the record is read releases nothing', async () => {
    clock = START + PENDING_ATTEMPT_TTL_MS + 1; let current = true;
    const checked = await recheckPlan('alice', STARTER, async () => { current = false; return record(); }, () => current);
    expect(checked).toEqual({ free: false, info: null }); expect(blockingAttempt('alice', STARTER)).not.toBeNull();
});

describe('what the buyer reads', () => {
    beforeEach(() => { jest.useFakeTimers({ now: START }); });
    const retryAt = START + PENDING_ATTEMPT_TTL_MS;
    // Rounded up to the next whole minute, so the plan really can be bought at the time shown.
    const shown = () => new Date(START + PENDING_ATTEMPT_TTL_MS + 50_000).toLocaleString(formatLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    test('says why the purchase is held and when to try again', () => {
        expect(pendingPlanText(retryAt)).toBe(t('paywallOffer.pendingUntil', { time: shown() }));
        expect(pendingPlanText(retryAt)).toContain(shown());
    });
    test('never shows a time that has passed or is unknown', () => {
        for (const at of [START, START - 1, null, undefined]) expect(pendingPlanText(at)).toBe(t('paywallOffer.pending'));
    });
    test('the paywall and the outcome card say the same; a pack keeps its own message', () => {
        const outcome = { kind: 'pending', retryAt } as const;
        expect(offerStatusText({ phase: 'done', kind: 'plan', outcome })).toBe(pendingPlanText(retryAt));
        expect(purchaseOutcomeText(outcome)).toBe(pendingPlanText(retryAt));
        expect(purchaseOutcomeText({ kind: 'pending' })).toBe(t('credits.pending'));
    });
    test.each([['en', en as Record<string, string>], ...Object.entries(APP_CATALOGS as Record<string, Record<string, string>>)])('%s names the time', (_locale, catalog) => {
        expect(catalog['paywallOffer.pendingUntil']).toContain('{time}');
    });
});
