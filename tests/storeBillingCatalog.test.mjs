import test from 'node:test';
import assert from 'node:assert/strict';
import { storeBillingCatalog, catalogMarkdown } from '../scripts/store-billing-catalog.mjs';
import { parseStoreEvent } from '../packages/adapters/revenuecat.js';
const catalog = storeBillingCatalog();
const event = (productId, store, subscription = false) => ({ event: {
    id: 'catalog-test-event', type: subscription ? 'INITIAL_PURCHASE' : 'NON_RENEWING_PURCHASE',
    product_id: productId, transaction_id: 'catalog-transaction', original_transaction_id: 'catalog-original',
    app_user_id: '11111111-1111-4111-8111-111111111111', store: store === 'ios' ? 'APP_STORE' : 'PLAY_STORE',
    environment: 'PRODUCTION', purchased_at_ms: 1793232000000, event_timestamp_ms: 1793232000000,
    expiration_at_ms: 1795910400000,
} });
test('active saleable products are exactly the post-0637 catalog in each store', () => {
    for (const store of ['ios', 'android']) {
        const expected = [156, 392, 1177].map(n => `ai.veyrnox.credits.${n}`);
        const product = id => store === 'android' ? `${id}:${id.split('.').at(-1)}` : id;
        expected.push(...['weekly', 'monthly', 'annual'].map(c => product(`ai.veyrnox.publish.${c}`)));
        expected.push(...['lite', 'starter', 'plus'].flatMap(f => ['monthly', 'annual'].map(c => product(`ai.veyrnox.generation.${f}.${c}`))));
        expected.push(...['lite', 'starter', 'plus'].map(f => product(`ai.veyrnox.generation.${f}.weekly`)));
        assert.deepEqual(catalog.filter(p => p.store === store).map(p => p.productId).sort(), expected.sort());
    }
});
test('migration prices, 0407 price points and latest credit amendments survive catalog extraction', () => {
    const ios = catalog.filter(p => p.store === 'ios');
    assert.deepEqual(ios.filter(p => p.offering === 'credits').map(p => [p.credits, p.priceUsdCents]).sort((a,b) => a[0]-b[0]), [[1050,999],[2620,2499],[7870,7499]]);
    assert.deepEqual(ios.filter(p => p.offering === 'publish').map(p => p.priceUsdCents).sort((a,b)=>a-b), [499,1500,12599]);
    assert.deepEqual(ios.filter(p => p.entitlement === 'generation').map(p => [p.plan,p.priceUsdCents,p.credits]).sort(), [
        ['lite-monthly',1000,1050],['lite-yearly',9699,1050],['plus-monthly',5900,6200],['plus-yearly',56900,6200],
        ['starter-monthly',1900,2000],['starter-yearly',18299,2000],
        ['lite-weekly',399,250],['starter-weekly',699,460],['plus-weekly',1999,1430],
    ].sort());
    assert.match(catalogMarkdown(), /\$24\.99/);
});
test('every saleable identifier is understood by the adapter for both normal and 3-day trial events', () => {
    const subs = catalog.filter(row => row.kind !== 'consumable');
    assert.equal(subs.filter(row => row.entitlement === 'generation').length, 18, '9 iOS + 9 Android generation products');
    assert.equal(subs.filter(row => row.offering === 'publish').length, 6, '3 iOS + 3 Android publish products');
    for (const row of catalog) {
        const normal = parseStoreEvent(event(row.productId, row.store, row.kind !== 'consumable'));
        assert.notEqual(normal.kind, 'ignore', row.productId);
        if (row.kind !== 'consumable') {
            assert.equal(normal.type, 'initial_purchase', `${row.productId} normal`);
            const trialBody = event(row.productId, row.store, true);
            trialBody.event.period_type = 'TRIAL';
            trialBody.event.expiration_at_ms = trialBody.event.purchased_at_ms + 3 * 86400 * 1000;
            const trial = parseStoreEvent(trialBody);
            assert.equal(trial.kind, 'subscription', `${row.productId} trial`);
            assert.equal(trial.action, 'activate', `${row.productId} trial action`);
            assert.equal(trial.type, row.entitlement === 'generation' ? 'initial_purchase_trial' : 'initial_purchase', `${row.productId} trial type`);
        }
    }
});
test('weekly plans sit in their own offering, because released apps refuse a weekly package in generation', () => {
    for (const store of ['ios', 'android']) {
        const generation = catalog.filter(p => p.store === store && p.entitlement === 'generation');
        assert.deepEqual(generation.filter(p => p.offering === 'generation_weekly').map(p => [p.package, p.plan]).sort(),
            [['lite-weekly', 'lite-weekly'], ['plus-weekly', 'plus-weekly'], ['starter-weekly', 'starter-weekly']]);
        assert.ok(generation.filter(p => p.offering === 'generation').every(p => p.period !== 'week'));
    }
});
test('neither store offers Ultra, while settlement still recognizes its identifiers', () => {
    assert.ok(!catalog.some(p => p.plan?.startsWith('ultra-')));
    for (const store of ['ios', 'android']) {
        assert.equal(catalog.filter(p => p.store === store && p.entitlement === 'generation').length, 9);
        const id = 'ai.veyrnox.generation.ultra.monthly' + (store === 'android' ? ':monthly' : '');
        assert.equal(parseStoreEvent(event(id, store, true)).kind, 'subscription');
    }
});
test('the old pack sizes are no longer offered but still settle', () => {
    for (const n of [209, 523, 1571]) {
        const id = `ai.veyrnox.credits.${n}`;
        assert.ok(!catalog.some(p => p.productId === id), id);
        assert.equal(parseStoreEvent(event(id, 'ios')).kind, 'purchase', id);
    }
});
test('retired products remain accepted for purchases and refunds but are not offered', () => {
    for (const store of ['ios', 'android']) {
        const id = 'ai.veyrnox.credits.270';
        assert.ok(!catalog.some(p => p.productId === id));
        const body = event(id, store);
        assert.equal(parseStoreEvent(body).kind, 'purchase');
        body.event.type = 'CANCELLATION'; body.event.cancel_reason = 'CUSTOMER_SUPPORT';
        assert.equal(parseStoreEvent(body).kind, 'refund');
    }
});
