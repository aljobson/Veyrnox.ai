import { appRuntimeFlag, appRuntimeText } from './appRuntime.js';

// ADR-0380 decision 5: a new account meets no optional pop-up before its first result. Shared by the website's server
// and browser code; apps/mobile/src/lib/firstResult.ts holds the same rule for the phone.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z)?$/;

/** @returns {string | null} the moment new accounts start to count from, or null when there is none to use. */
export function cleanSince(value) {
    if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
    return Number.isFinite(Date.parse(value)) ? value : null;
}

// Null unless `firstRun` is on and `firstRunSince` is a date: accounts from before that date keep today's prompts.
export function firstRunSince(env = process.env) {
    return appRuntimeFlag('firstRun', env) ? cleanSince(appRuntimeText('firstRunSince', env)) : null;
}

/**
 * What GET /api/v1/account says about the optional prompts.
 *   older   an account from before the switch
 *   made    a new account that has at least one stored result
 *   held    a new account with no stored result (a failed or refunded job stores nothing)
 *   unknown the answer is missing or unreadable: ask again, and show nothing meanwhile
 */
export function firstResultState(account, since) {
    const created = Date.parse(account?.created_at ?? '');
    if (!Number.isFinite(created)) return 'unknown';
    if (created < Date.parse(since)) return 'older';
    if (!Number.isInteger(account.assets) || account.assets < 0) return 'unknown';
    return account.assets > 0 ? 'made' : 'held';
}
