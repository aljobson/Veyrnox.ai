import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ApiError, type ApiClient } from '../src/lib/api';
import { attachMessage, attachReferral, fetchReferrals, friendsLine, normalizeReferralCode, referralLink } from '../src/lib/referrals';

const apiWith = (result: unknown) => {
    const request = jest.fn(async () => {
        if (result instanceof Error) throw result;
        return result;
    });
    return { api: { request } as unknown as ApiClient, request };
};

describe('referral codes', () => {
    test('accepts a code as typed: trimmed and upper-cased, ten characters from the allowed alphabet', () => {
        expect(normalizeReferralCode(' abcdefgh23 ')).toBe('ABCDEFGH23');
        expect(normalizeReferralCode('ABCDEFGH23')).toBe('ABCDEFGH23');
    });

    test('refuses codes with I, L, O, 0 or 1, the wrong length, or non-text', () => {
        expect(normalizeReferralCode('ABCDEFGH10')).toBeNull();
        expect(normalizeReferralCode('ABCDEFGHIL')).toBeNull();
        expect(normalizeReferralCode('ABCDEFGH2')).toBeNull();
        expect(normalizeReferralCode('ABCDEFGH234')).toBeNull();
        expect(normalizeReferralCode('')).toBeNull();
        expect(normalizeReferralCode(undefined)).toBeNull();
    });

    test('builds the link a friend opens', () => {
        expect(referralLink('ABCDEFGH23')).toBe('https://veyrnox.ai/?ref=ABCDEFGH23');
    });

    test('words the friend count', () => {
        expect(friendsLine(0)).toBe('No friends have joined through your link yet.');
        expect(friendsLine(1)).toBe('1 friend has joined through your link.');
        expect(friendsLine(7)).toBe('7 friends have joined through your link.');
    });
});

describe('fetchReferrals', () => {
    test('returns the code, count, Credit totals and live terms when the feature is on', async () => {
        const { api, request } = apiWith({ enabled: true, code: 'ABCDEFGH23', referred: 3, pending: 157, earned: 393, program: { percent: 15, months: 12 } });
        expect(await fetchReferrals(api)).toEqual({ enabled: true, code: 'ABCDEFGH23', referred: 3, pending: 157, earned: 393, program: { percent: 15, months: 12 } });
        expect(request).toHaveBeenCalledWith('/api/v1/referrals');
    });

    test('says off when the server says off or sends something unusable', async () => {
        expect(await fetchReferrals(apiWith({ enabled: false }).api)).toEqual({ enabled: false });
        expect(await fetchReferrals(apiWith({ enabled: true, code: 'bad' }).api)).toEqual({ enabled: false });
        expect(await fetchReferrals(apiWith({ enabled: true }).api)).toEqual({ enabled: false });
    });

    test('a climbing share comes with its steps, and unusable steps leave the share alone', async () => {
        const steps = [{ friends: 1, percent: 5 }, { friends: 3, percent: 10 }];
        const program = async (value: unknown) => {
            const info = await fetchReferrals(apiWith({ enabled: true, code: 'ABCDEFGH23', referred: 3, program: value }).api);
            return info.enabled ? info.program : undefined;
        };
        expect(await program({ percent: 10, months: 12, steps, paying: 4 })).toEqual({ percent: 10, months: 12, climb: { steps, paying: 4 } });
        for (const bad of [[], [{ friends: 1 }], [null], 'x', null]) expect(await program({ percent: 10, months: 12, steps: bad, paying: 4 })).toEqual({ percent: 10, months: 12 });
    });

    test('an older server, or the programme off, gives no terms', async () => {
        const none = { enabled: true, code: 'ABCDEFGH23', referred: 3, pending: 0, earned: 0, program: null };
        expect(await fetchReferrals(apiWith({ enabled: true, code: 'ABCDEFGH23', referred: 3 }).api)).toEqual(none);
        expect(await fetchReferrals(apiWith({ enabled: true, code: 'ABCDEFGH23', referred: 3, pending: -1, earned: 'x', program: { percent: '15', months: 12 } }).api)).toEqual(none);
    });

    test('treats a missing or bad count as zero', async () => {
        expect(await fetchReferrals(apiWith({ enabled: true, code: 'ABCDEFGH23', referred: 'x' }).api)).toEqual({ enabled: true, code: 'ABCDEFGH23', referred: 0, pending: 0, earned: 0, program: null });
    });
});

describe('attachReferral', () => {
    test('sends only the normalised code', async () => {
        const { api, request } = apiWith({ attached: true });
        await attachReferral(api, ' abcdefgh23 ');
        const [path, init] = request.mock.calls[0] as unknown as [string, RequestInit];
        expect(path).toBe('/api/v1/referrals/attach');
        expect(JSON.parse(init.body as string)).toEqual({ code: 'ABCDEFGH23' });
    });

    test('does not call the server for a malformed code', async () => {
        const { api, request } = apiWith({ attached: true });
        await expect(attachReferral(api, 'nope')).rejects.toMatchObject({ code: 'invalid_code' });
        expect(request).not.toHaveBeenCalled();
    });
});

describe('attachMessage', () => {
    test('explains each refusal in plain words', () => {
        expect(attachMessage(new ApiError(400, 'invalid_code'))).toMatch(/does not look right/i);
        expect(attachMessage(new ApiError(400, 'self_referral'))).toMatch(/your own/i);
        expect(attachMessage(new ApiError(409, 'not_new'))).toMatch(/new accounts/i);
        expect(attachMessage(new ApiError(409, 'already_attached'))).toMatch(/already/i);
        expect(attachMessage(new ApiError(404, 'not_found'))).toMatch(/not available/i);
        expect(attachMessage(new ApiError(0, 'network'))).toMatch(/connection/i);
        expect(attachMessage(new Error('x'))).toMatch(/try again/i);
    });
});

describe('the message after using a friend\'s code', () => {
    const FIRST_PACK_WORDS = /\bfirst\b|erste|पहल|primer|перв|첫|premier|أول|第一|primeir|初めて/i;

    test.each(['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'])('%s does not limit the reward to a first Credit Pack', (locale) => {
        const file = locale === 'en' ? 'en/referrals.ts' : `app/${locale}.ts`;
        const source = readFileSync(join(__dirname, '../src/lib/i18n/messages', file), 'utf8');
        const message = source.match(/"referrals\.doneYourfriendearnsCreditswhenyou": "([^"]+)"/)?.[1];
        expect(message).toBeTruthy();
        expect(message).not.toMatch(FIRST_PACK_WORDS);
    });
});
