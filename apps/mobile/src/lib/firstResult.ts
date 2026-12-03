import { firstRunEnabled } from './signupDraft';

// ADR-0380 decision 5: a new account meets no optional pop-up before its first result. The same rule as the website's
// lib/firstResult.js: keep them in step.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z)?$/;

// Null unless first run is on and the date is usable: accounts from before that date keep today's prompts.
export function firstRunSince(value: string | undefined = process.env.EXPO_PUBLIC_FIRST_RUN_SINCE, enabled: boolean = firstRunEnabled()): string | null {
    return enabled && typeof value === 'string' && ISO_DATE.test(value) && Number.isFinite(Date.parse(value)) ? value : null;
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
