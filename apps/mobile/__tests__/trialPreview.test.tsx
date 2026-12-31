import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { TrialPreview, TrialPreviewBody } from '../src/billing/TrialPreview';
import { verifiedProduct } from '../src/billing/paidOffer';
import { textOf } from './publishDepthTestHelpers';

// Shown before anyone has an account, so the plan list has to be read without one.
void [RN.Text, RN.View];
const TRIAL = { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 };
const starter = (introPrice?: unknown) => {
    const product = { identifier: 'ai.veyrnox.generation.starter.monthly', title: 'Starter', price: 10, priceString: '£10.00', currencyCode: 'GBP', introPrice };
    return { identifier: 'starter-monthly', product: introPrice ? verifiedProduct(product as never, 2) : product };
};
const CATALOG = { trial_days: 0, plans: [{ id: 'starter-monthly', credits: 200, billing_interval: 'month' }] };
const realFetch = globalThis.fetch;
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); globalThis.fetch = realFetch; });

async function shown(pkg: unknown, fetcher: jest.Mock) {
    globalThis.fetch = fetcher as unknown as typeof fetch;
    await act(async () => root.render(<TrialPreview.Provider value={{ packages: [pkg] as never }}>
        <RN.Text><TrialPreviewBody trial="3 days free" fallback="Paid plans" /></RN.Text>
    </TrialPreview.Provider>));
    return textOf(root.container);
}
const answers = (body: unknown, ok = true) => jest.fn(async () => ({ ok, status: ok ? 200 : 503, json: async () => body }));

test('a signed-out person with an eligible plan is told about the free trial', async () => {
    const fetcher = answers(CATALOG);
    expect(await shown(starter(TRIAL), fetcher)).toBe('3 days free');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit | undefined];
    expect(url).toMatch(/\/api\/credit-subscription-plans$/);
    expect(JSON.stringify(init ?? {})).not.toMatch(/authorization/i);
});

test.each([
    ['the plan list cannot be reached', jest.fn(async () => { throw new Error('offline'); })],
    ['the server refuses', answers({ error: 'unavailable' }, false)],
    ['the server lists no matching plan', answers({ trial_days: 0, plans: [] })],
])('no trial is promised when %s', async (_name, fetcher) => {
    expect(await shown(starter(TRIAL), fetcher)).toBe('Paid plans');
});

test('no trial is promised, and nothing is fetched, when the store offers none', async () => {
    const fetcher = answers(CATALOG);
    expect(await shown(starter(), fetcher)).toBe('Paid plans');
    expect(fetcher).not.toHaveBeenCalled();
});
