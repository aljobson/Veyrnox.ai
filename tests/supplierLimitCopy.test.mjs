// A supplier limit refuses the request before a job runs. The person must read why, not a generic failure
// that looks like a problem with their photo (Triptych Shooting, 2026-12-28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { providerSpendBody, providerSpendLimit } from '../lib/providerSpend.js';

const { ERROR_COPY } = fixture('en', '/app/create').load('app/veyrnox/_lib/createErrors.js');
const spendCode = scope => providerSpendBody(providerSpendLimit({ code: 'PROVIDER_SPEND_LIMIT', scope, retry_after_seconds: 60 })).error;
const LIMITS = [...new Set(['provider_hour', 'provider_day', 'global_hour', 'user_hour', 'user_day', 'user_inflight'].map(spendCode))];
// Charged and handed back, so its words say refunded.
const CODES = [...LIMITS, 'provider_busy'];

test('every supplier limit refusal has its own words on the website, in every language', async () => {
    for (const code of LIMITS) assert.match(ERROR_COPY[code] ?? '', /Nothing was charged/, code);
    assert.match(ERROR_COPY.provider_busy, /Credits refunded/);
    for (const { code: locale } of LOCALES) {
        const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/data-errors.mjs`);
        assert.equal(CODES.length, 3);
        for (const code of CODES) assert.ok(messages[`app.create.error.${code}`], `${locale} ${code}`);
    }
});

test('the phone app shows the same words instead of its generic failure', () => {
    const phone = readFileSync(new URL('../apps/mobile/src/lib/failedJob.ts', import.meta.url), 'utf8');
    const shown = phone.slice(phone.indexOf('CREATE_ERROR_CODES'), phone.indexOf(']);'));
    for (const code of [...CODES, 'provider_admission_paused', 'debit_failed']) assert.ok(shown.includes(`'${code}'`), code);
});
