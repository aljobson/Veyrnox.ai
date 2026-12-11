import { firstRunEnabled } from './signupDraft';

// ADR-0380 decision 5: a new account meets no optional pop-up before its first result. The same rule as the website's
// lib/firstResult.js: keep them in step.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z)?$/;
const RELEASE_FIRST_RUN_SINCE = '2026-12-06';
const releaseFirstRunDefault = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__ === false;

// Null unless first run is on and the date is usable: accounts from before that date keep today's prompts.
export function firstRunSince(value: string | undefined = process.env.EXPO_PUBLIC_FIRST_RUN_SINCE, enabled: boolean = firstRunEnabled()): string | null {
    // Direct Xcode archives do not load the EAS profile environment. Match the production EAS date when the
    // variable is absent so the owner-accepted release also keeps optional prompts out of the first creation.
    const resolved = value === undefined && releaseFirstRunDefault() ? RELEASE_FIRST_RUN_SINCE : value;
    return enabled && typeof resolved === 'string' && ISO_DATE.test(resolved) && Number.isFinite(Date.parse(resolved)) ? resolved : null;
}

// older: from before the switch. made: new, with at least one stored result. held: new, and none (a failed or refunded job stores
// nothing). unknown: missing or unreadable, so ask again and show nothing meanwhile.
export type FirstResultState = 'older' | 'made' | 'held' | 'unknown';

export function firstResultState(account: unknown, since: string): FirstResultState {
    const { created_at, assets } = (typeof account === 'object' && account !== null ? account : {}) as { created_at?: unknown; assets?: unknown };
    const created = typeof created_at === 'string' ? Date.parse(created_at) : NaN;
    if (!Number.isFinite(created)) return 'unknown';
    if (created < Date.parse(since)) return 'older';
    if (!Number.isInteger(assets) || (assets as number) < 0) return 'unknown';
    return (assets as number) > 0 ? 'made' : 'held';
}
