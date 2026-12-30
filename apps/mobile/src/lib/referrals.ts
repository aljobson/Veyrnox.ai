import { plural, t } from './i18n';
import { ApiError, type ApiClient } from './api';

// ADR-0071: a friend you send who buys their first Credit Pack earns you Credits. Mirrors
// lib/referrals.js; the alphabet leaves out I, L, O, 0 and 1 so a code is hard to misread.
const CODE_RE = /^[2-9A-HJKMNP-Z]{10}$/;

export function normalizeReferralCode(value: unknown): string | null {
    if (typeof value !== 'string' || value.length > 32) return null;
    const code = value.trim().toUpperCase();
    return CODE_RE.test(code) ? code : null;
}

export const referralLink = (code: string): string => `https://veyrnox.ai/?ref=${code}`;

export function friendsLine(count: number): string {
    if (count === 0) return t('referrals.nofriendshavejoinedthroughyourlink');
    return plural('referrals.friends', count);
}

// The live ADR-0411 terms. Null while that programme is off: the first-Pack terms (ADR-0071) apply.
// With steps, the share climbs with the friends who have paid and percent is the share now.
export type ReferralStep = { readonly friends: number; readonly percent: number };
export type ReferralTerms = { readonly percent: number; readonly months: number; readonly climb?: { readonly steps: readonly ReferralStep[]; readonly paying: number } };
export type ReferralInfo =
    | { readonly enabled: false }
    | { readonly enabled: true; readonly code: string; readonly referred: number; readonly pending: number; readonly earned: number; readonly program: ReferralTerms | null };

const whole = (value: unknown): number => (Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : 0);

function terms(value: unknown): ReferralTerms | null {
    const { percent, months, steps, paying } = (value ?? {}) as { percent?: unknown; months?: unknown; steps?: unknown; paying?: unknown };
    if (!whole(percent) || !whole(months)) return null;
    const climb = Array.isArray(steps) ? steps.map((s: { friends?: unknown; percent?: unknown } | null) => ({ friends: whole(s?.friends), percent: whole(s?.percent) })) : [];
    const flat = { percent: whole(percent), months: whole(months) };
    return climb.length && climb.every((s) => s.friends && s.percent) ? { ...flat, climb: { steps: climb, paying: whole(paying) } } : flat;
}

// The best share a person can reach under the live terms; null while the programme is off.
export function topPercent(info: ReferralInfo): number | null {
    if (!info.enabled || !info.program) return null;
    return Math.max(info.program.percent, ...(info.program.climb?.steps ?? []).map((s) => s.percent));
}

// Off means the server flag is off or the answer is unusable: show nothing rather than a broken screen.
export async function fetchReferrals(api: ApiClient): Promise<ReferralInfo> {
    const r = await api.request<{ enabled?: boolean; code?: unknown; referred?: unknown; pending?: unknown; earned?: unknown; program?: unknown }>('/api/v1/referrals');
    const code = normalizeReferralCode(r.code);
    if (r.enabled !== true || !code) return { enabled: false };
    return { enabled: true, code, referred: whole(r.referred), pending: whole(r.pending), earned: whole(r.earned), program: terms(r.program) };
}

export async function attachReferral(api: ApiClient, raw: string): Promise<void> {
    const code = normalizeReferralCode(raw);
    if (!code) throw new ApiError(400, 'invalid_code');
    await api.request('/api/v1/referrals/attach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
    });
}

export function attachMessage(err: unknown): string {
    if (!(err instanceof ApiError)) return t('referrals.couldnotusethatcodeTryagain');
    switch (err.code) {
        case 'invalid_code':
            return t('referrals.thatcodedoesnotlookrightIt');
        case 'self_referral':
            return t('referrals.youcannotuseyourowncode');
        case 'not_new':
            return t('referrals.codesonlyworkfornewaccounts');
        case 'already_attached':
            return t('referrals.alreadyAttached');
        case 'not_found':
            return t('referrals.referralsarenotavailablerightnow2');
        case 'network':
            return t('referrals.noconnectionCheckitandtryagain');
        default:
            return t('referrals.couldnotusethatcodeTryagain');
    }
}
