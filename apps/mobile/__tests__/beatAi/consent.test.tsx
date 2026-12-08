import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { CONSENT_DECLINED_MESSAGE, ConsentDeclinedError } from '../../src/lib/aiConsent';
import { t } from '../../src/lib/i18n';
import { client, files, owner, beatId, doc, quote, id } from './fixtures';
import type { Pending } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: jest.fn(() => true), hasAgreed: jest.fn(async () => false), ensure: jest.fn() };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

let root: Root;
const order: string[] = [];
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    root = createRoot(); order.length = 0;
    mockConsent.hasAgreed.mockResolvedValue(false);
    mockConsent.ensure.mockReset();
});
afterEach(async () => { await act(async () => root.unmount()); });

async function openSheet(decline = false) {
    const c = client(), storage = pendingStore(files().port);
    c.request.mockImplementation(async (path: string) => {
        order.push(path);
        return path.endsWith('/music/generation-quotes') ? quote : { generation_id: id(9), state: 'queued' };
    });
    mockConsent.ensure.mockImplementation(async () => { order.push('consent'); if (decline) throw new ConsentDeclinedError(); });
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage, current: () => true, off: jest.fn(), finish: async () => ({ noticeKey: '' }) });
    request.open();
    await act(async () => root.render(<BeatAiSheet request={request} client={c.client} doc={doc()} op="generate" onClose={request.close} embedded />));
    const prompt = () => root.container.queryAll(n => n.props.accessibilityLabel === t('beatAi.prompt') && typeof n.props.onChangeText === 'function')[0];
    await act(async () => prompt().props.onChangeText('warm analog keys'));
    return { c, request };
}
const press = async (match: (n: { props: Record<string, unknown> }) => boolean) => {
    const node = root.container.queryAll(n => match(n) && typeof n.props.onClick === 'function')[0];
    expect(node).toBeDefined();
    await act(async () => { node.props.onClick({ nativeEvent: {} }); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
};
const text = (value: string) => root.container.queryAll(n => n.children.includes(value)).length;

test('the AI composer asks for data-sharing consent on entry, before any price is shown', async () => {
    await openSheet();
    expect(mockConsent.ensure).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['consent']);
});

test('declining consent shows the message and asks for no price and sends nothing', async () => {
    const { c } = await openSheet(true);
    expect(text(CONSENT_DECLINED_MESSAGE)).toBeGreaterThan(0);
    await press(n => n.props.testID === 'music-ai-submit');
    expect(mockConsent.ensure).toHaveBeenCalledTimes(2);
    expect(c.request).not.toHaveBeenCalled();
    expect(text(t('beatAi.priceValue', { credits: 37 }))).toBe(0);
    expect(text(t('beatAi.elapsed', { seconds: 0 }))).toBe(0);
});

test('consent comes before the price and one confirm sends exactly one create with its idempotency key', async () => {
    const { c } = await openSheet();
    await press(n => n.props.testID === 'music-ai-submit');
    expect(text(t('beatAi.priceValue', { credits: 37 }))).toBeGreaterThan(0);
    expect(order).toEqual(['consent', 'consent', '/api/v1/music/generation-quotes']);
    await press(n => n.props.accessibilityLabel === t('beatAi.send'));
    const creates = c.request.mock.calls.filter(([path]) => path === '/api/v1/music/generations');
    expect(creates).toHaveLength(1);
    expect(JSON.parse(creates[0][1].body)).toEqual({ quote_id: quote.quote_id, idempotency_key: 'beat-ai.00000000-0000-4000-8000-000000000042' });
});
