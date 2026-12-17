import { acceptOffer, confirmAccepted, matchesAccepted } from '../src/billing/acceptedOffer';

const pkg = (productId: string, extra: Record<string, unknown> = {}) => ({ identifier: productId, product: { identifier: productId, title: productId, price: 9.99, priceString: '£9.99', currencyCode: 'GBP', ...extra } }) as any;
const plan = pkg('ai.veyrnox.generation.starter.monthly'), pack = pkg('ai.veyrnox.credits.156'), publish = pkg('ai.veyrnox.publish.monthly');
const api = (plans: unknown, packs: unknown = { packs: [{ store_product_id: 'ai.veyrnox.credits.156', credits: 156 }] }) => ({
    request: jest.fn(async (path: string) => path.startsWith('/api/credit-packs') ? packs : plans) }) as any;
const planList = (credits = 200, trial: unknown = 0) => ({ trial_days: trial, plans: [{ id: 'starter-monthly', credits, billing_interval: 'month' }] });

test('each kind of card may only accept its own kind of product, with a grant only where one is shown', () => {
    expect(acceptOffer(plan, 'generation', 200)).toMatchObject({ kind: 'generation', productId: plan.product.identifier, grant: 200 });
    expect(acceptOffer(plan, 'generation', null)).toBeNull();
    expect(acceptOffer(plan, 'pack', 200)).toBeNull();
    expect(acceptOffer(pack, 'generation', 156)).toBeNull();
    expect(acceptOffer(publish, 'publish', null)).toMatchObject({ kind: 'publish', grant: null });
    expect(acceptOffer(publish, 'publish', 5)).toBeNull();
    expect(acceptOffer(pkg('ai.veyrnox.generation.starter.monthly', { price: 0 }), 'generation', 200)).toBeNull();
    expect(acceptOffer(null, 'pack', 156)).toBeNull();
});

test('a changed price, price text or currency no longer matches the accepted offer', () => {
    const accepted = acceptOffer(plan, 'generation', 200)!;
    expect(matchesAccepted(plan, accepted)).toBe(true);
    expect(matchesAccepted(pkg(plan.product.identifier, { price: 12.99 }), accepted)).toBe(false);
    expect(matchesAccepted(pkg(plan.product.identifier, { priceString: '£12.99' }), accepted)).toBe(false);
    expect(matchesAccepted(pkg(plan.product.identifier, { currencyCode: 'EUR' }), accepted)).toBe(false);
    expect(matchesAccepted(pkg('ai.veyrnox.generation.plus.monthly'), accepted)).toBe(false);
});

test.each([
    ['the same grant and no trial', planList(), true],
    ['a changed grant', planList(500), false],
    ['a positive trial', planList(200, 7), false],
    ['a missing trial value', { plans: planList().plans }, false],
])('a Generation plan is confirmed against a fresh plan list: %s → %s', async (_name, plans, ok) => {
    const client = api(plans);
    expect(await confirmAccepted(plan, acceptOffer(plan, 'generation', 200)!, client, 'ios')).toBe(ok);
    expect(client.request).toHaveBeenCalledWith('/api/credit-subscription-plans', { cache: 'no-store' });
});

test('a pack is confirmed against a fresh pack list for its platform, and a failed read is never a yes', async () => {
    const accepted = acceptOffer(pack, 'pack', 156)!;
    const client = api(null);
    expect(await confirmAccepted(pack, accepted, client, 'android')).toBe(true);
    expect(client.request).toHaveBeenCalledWith('/api/credit-packs?channel=android', { cache: 'no-store' });
    expect(await confirmAccepted(pack, accepted, api(null, { packs: [{ store_product_id: 'ai.veyrnox.credits.156', credits: 100 }] }), 'ios')).toBe(false);
    expect(await confirmAccepted(pack, accepted, { request: jest.fn(async () => { throw new Error('offline'); }) } as any, 'ios')).toBe(false);
});
