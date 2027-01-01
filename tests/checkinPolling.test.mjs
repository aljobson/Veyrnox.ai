import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { checkinStatusReader, createCheckinStatusReader } from '../app/veyrnox/_lib/checkinStatus.js';

for (const status of [401, 403, 404, 409, 429]) test(`web status ${status} stops reads through repeated focus/manual opens until tomorrow`, async () => {
    let clock = Date.parse('2026-10-23T12:00:00Z'), calls = 0;
    const reader = createCheckinStatusReader(async () => { calls++; throw { status, code: 'account_unavailable' }; }, () => clock);
    await reader.read();
    for (let i = 0; i < 30; i++) { clock += 60_000; await reader.read(); }
    assert.equal(calls, 1); assert.equal(reader.due(), false);
    clock += 86400000; await reader.read(); assert.equal(calls, 2);
});
for (const error of [{ status: 503 }, { code: 'network_error' }]) test(`web ${JSON.stringify(error)} retries with bounded backoff`, async () => {
    let clock = Date.parse('2026-10-23T12:00:00Z'), calls = 0;
    const reader = createCheckinStatusReader(async () => { calls++; throw error; }, () => clock);
    await reader.read();
    for (const delay of [60_000, 120_000, 240_000]) {
        const before = calls;
        clock += delay - 1; await reader.read(); assert.equal(calls, before);
        clock++; await reader.read(); assert.equal(calls, before + 1);
    }
    clock += 3600000; await reader.read(); assert.equal(calls, 4);
});
test('web status readers share in-flight work; terminal claim refusal wins over an older GET', async () => {
    let resolve, calls = 0;
    const reader = createCheckinStatusReader(() => { calls++; return new Promise(r => { resolve = r; }); });
    const a = reader.read(), b = reader.read();
    await Promise.resolve(); assert.equal(calls, 1);
    reader.stop(); resolve({ claimed_today: false });
    assert.equal(await a, null); assert.equal(await b, null);
    assert.equal(reader.due(), false);
});
test('web: a person without a paid plan has no check-in to show', async () => {
    assert.equal(await checkinStatusReader('no-plan', async () => ({ ok: true, eligible: false })).read(), null);
    const paying = { ok: true, eligible: true, claimed_today: false };
    assert.equal(await checkinStatusReader('paying', async () => paying).read(), paying);
});
test('web: an answer that there is no check-in is asked again after an hour, and a check-in is not', async () => {
    let clock = Date.parse('2027-01-01T09:00:00Z'), calls = 0;
    const answers = [null, null, { claimed_today: false }];
    const reader = createCheckinStatusReader(async () => answers[calls++], () => clock);
    await reader.read();
    clock += 3_599_999; assert.equal(reader.due(), false); await reader.read(); assert.equal(calls, 1);
    clock++; assert.equal(reader.due(), true); assert.equal(await reader.read(), null); assert.equal(calls, 2);
    clock += 3_600_000; assert.deepEqual(await reader.read(), { claimed_today: false }); assert.equal(calls, 3);
    clock += 7_200_000; assert.equal(reader.due(), false); await reader.read(); assert.equal(calls, 3);
});
test('web: a plan that goes live is read once more, and a status that is already there is not', async () => {
    const answers = [null, { claimed_today: false }]; let calls = 0;
    const reader = createCheckinStatusReader(async () => answers[calls++]);
    assert.equal(await reader.read(), null);
    assert.equal(await reader.read(), null); assert.equal(calls, 1);
    reader.renew(); assert.deepEqual(await reader.read(), { claimed_today: false }); assert.equal(calls, 2);
    reader.renew(); await reader.read(); assert.equal(calls, 2);
});
test('web: a plan that goes live while the first read is still out gets one more read, only when that answer was none', async () => {
    const waiting = [];
    const fetchStatus = () => new Promise(resolve => { waiting.push(resolve); });
    const reader = createCheckinStatusReader(fetchStatus);
    const first = reader.read(); await Promise.resolve();
    reader.renew(); waiting[0](null); await new Promise(resolve => setImmediate(resolve));
    assert.equal(waiting.length, 2);
    waiting[1]({ claimed_today: false });
    assert.deepEqual(await first, { claimed_today: false });
    const other = createCheckinStatusReader(fetchStatus), second = other.read(); await Promise.resolve();
    other.renew(); waiting[2]({ claimed_today: true }); await second;
    assert.equal(waiting.length, 3);
});
test('web: the host reads again when a plan goes live, not on every balance change', () => {
    const source = path => readFileSync(new URL(`../app/veyrnox/${path}`, import.meta.url), 'utf8');
    const host = source('_components/CheckInHost.js');
    assert.match(host, /addEventListener\('veyrnox:plan-live', renew\)/);
    assert.match(host, /removeEventListener\('veyrnox:plan-live', renew\)/);
    assert.doesNotMatch(host, /balance-changed/);
    for (const page of ['_components/CreditSubscriptions.js', 'app/publish/plan/PublishPlanPanel.js']) assert.match(source(page), /dispatchEvent\(new Event\('veyrnox:plan-live'\)\)/, page);
});
test('credits entry uses host status events and never issues a GET', () => {
    let enabled, effect;
    const source = readFileSync('app/veyrnox/_components/CheckInEntry.js', 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
    const stubs = {
        react: { useState: () => [false, value => { enabled = value; }], useEffect: callback => { effect = callback; } },
        'react/jsx-runtime': { jsx: () => null },
        '../../../components/I18nProvider': { useI18n: () => ({ t: key => key }) },
        '../../lib/authClient': { getStoredUserId: () => 'alice', onSessionChange: () => () => {} },
    };
    const exports = {};
    new Function('require', 'exports', output)(name => { assert.ok(name in stubs, name); return stubs[name]; }, exports);
    const previous = globalThis.window;
    globalThis.window = new EventTarget();
    let requests = 0;
    window.addEventListener('veyrnox:checkin-status-request', () => { requests++; });
    try {
        exports.CheckInEntry(); const cleanup = effect();
        assert.equal(requests, 1); assert.equal(enabled, false);
        window.dispatchEvent(new CustomEvent('veyrnox:checkin-status', { detail: { user: 'alice', status: { ok: true } } }));
        assert.equal(enabled, true);
        window.dispatchEvent(new CustomEvent('veyrnox:checkin-status', { detail: { user: 'bob', status: null } }));
        assert.equal(enabled, true);
        window.dispatchEvent(new CustomEvent('veyrnox:checkin-status', { detail: { user: 'alice', status: null } }));
        assert.equal(enabled, false); cleanup();
    } finally { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; }
});
