import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';
import { storeBillingEnabled, storeSalesOpen, storeSandboxAllowed, storeReviewUserId } from '../lib/storeBilling.js';

const config = parseJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const grouped = value => ({ APP_RUNTIME_FLAGS: JSON.stringify(value) });
const SWITCHES = [
    { name: 'recording', isOn: storeBillingEnabled, key: 'storeBilling', binding: 'STORE_BILLING_ENABLED' },
    { name: 'sales', isOn: storeSalesOpen, key: 'storeSales', binding: 'STORE_SALES_ENABLED' },
];

test('production records and sells store purchases, as explicit keys in APP_RUNTIME_FLAGS (ADR-0108 amendments 6 and 16)', () => {
    const flags = JSON.parse(config.vars.APP_RUNTIME_FLAGS);
    assert.equal(flags.storeBilling, true, 'storeBilling is named and on');
    assert.equal(flags.storeSales, true, 'storeSales is named and on');
    assert.equal(storeBillingEnabled(config.vars), true);
    assert.equal(storeSalesOpen(config.vars), true);
    assert.equal(storeSandboxAllowed(config.vars), false, 'production never credits a sandbox purchase');
    assert.equal(Object.hasOwn(config.vars, 'STORE_REVIEW_USER_ID'), false, 'the App Review account is a secret, never a var');
});

test('staging keeps recording on and sandbox crediting through its own vars', () => {
    assert.equal(storeBillingEnabled(config.env.staging.vars), true);
    assert.equal(storeSandboxAllowed(config.env.staging.vars), true);
});

for (const { name, isOn, key, binding } of SWITCHES) {
    test(`${name} opens on exactly true in the group, or on its own binding`, () => {
        assert.equal(isOn(grouped({ [key]: true })), true);
        assert.equal(isOn({ [binding]: 'true' }), true);
        assert.equal(isOn({ ...grouped({ [key]: false }), [binding]: 'true' }), true);
    });

    test(`${name} stays off when unset, malformed or not exactly true`, () => {
        for (const env of [{}, grouped({}), grouped({ [key]: 'true' }), grouped({ [key]: 1 }), grouped([key]),
            { APP_RUNTIME_FLAGS: '{' }, { [binding]: 'TRUE' }, { [binding]: '' }]) {
            assert.equal(isOn(env), false, JSON.stringify(env));
        }
    });

    test(`${name}: its own binding set to "false" closes it whatever the group says`, () => {
        assert.equal(isOn({ ...grouped({ [key]: true }), [binding]: 'false' }), false);
    });
}

test('one switch never opens the other', () => {
    assert.equal(storeSalesOpen(grouped({ storeBilling: true })), false);
    assert.equal(storeBillingEnabled(grouped({ storeSales: true })), false);
});

test('sandbox crediting and the review account can never come from the group', () => {
    const env = grouped({
        storeSandbox: true, storeBillingAllowSandbox: true, STORE_BILLING_ALLOW_SANDBOX: 'true',
        storeReviewUserId: '11111111-2222-4333-8444-555555555555', STORE_REVIEW_USER_ID: '11111111-2222-4333-8444-555555555555',
    });
    assert.equal(storeSandboxAllowed(env), false);
    assert.equal(storeReviewUserId(env), null);
});
