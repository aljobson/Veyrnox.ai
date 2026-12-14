// Like the website, each song part asks for permission again.
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { aiPaths } from '../../src/lib/beatAi/shared';
import { t } from '../../src/lib/i18n';
import { asset, beatId, client, doc, files, id, owner, quote } from './fixtures';
import type { AiDoc, Op, Pending } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: () => true, hasAgreed: async () => true, ensure: async () => undefined };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

let root: Root;
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const nodes = (match: (props: Record<string, any>) => boolean) => root.container.queryAll(n => match(n.props));
const tap = async (node: { props: Record<string, any> }) => { await act(async () => node.props.onClick({ nativeEvent: {} })); await settle(); };
const box = () => nodes(p => p.accessibilityRole === 'checkbox' && typeof p.onClick === 'function')[0];
const ticked = () => box().props.accessibilityState?.checked ?? box().props['aria-checked'];
// The song buttons by place, so the test does not depend on how they are named.
const part = (index: number) => nodes(p => typeof p.onClick === 'function' && /Song/.test(String(p.accessibilityLabel)))[index];
const asks = () => root.container.queryAll(n => n.children.includes(t('beatAi.rights')) && n.props.accessibilityLiveRegion === 'polite').length > 0;

function twoParts(): AiDoc {
    const base = doc(), region = (n: number) => ({ id: `r${n}`, start: 0, length: 3840, assetId: `a${n}`, phaseSec: 0, reverse: false });
    return { ...base, assets: { a1: { ...asset, name: 'Song one' }, a2: { ...asset, name: 'Song two' } },
        tracks: [1, 2].map(n => ({ ...base.tracks[0], id: `t${n}`, kind: 'audio', name: `Song ${n}`, regions: [region(n)] })) as unknown as AiDoc['tracks'] };
}
async function open(op: Op) {
    const c = client();
    c.request.mockImplementation(async (path: string) => path.endsWith('/quote') ? quote
        : { version_id: id(6), current_version: { id: id(6) }, actions: ['stems', 'target_stem', 'extend', 'replace_section'] });
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage: pendingStore(files().port), current: () => true, off: jest.fn(), finish: async () => ({ noticeKey: '' }) });
    request.open();
    await act(async () => root.render(<BeatAiSheet request={request} client={c.client} doc={twoParts()} op={op} onClose={request.close} />)); await settle();
    return () => c.request.mock.calls.filter(([path]) => path.endsWith(aiPaths(op, id(5)).quote));
}

test.each(['stems', 'targetStems'] as const)('%s: another part asks for permission again before its price can be read', async op => {
    const quotes = await open(op);
    await tap(part(0)); expect(asks()).toBe(true); await tap(box()); expect(ticked()).toBe(true); expect(asks()).toBe(false);
    await tap(part(1)); expect(ticked()).toBe(false); expect(asks()).toBe(true);
    const price = () => nodes(p => p.accessibilityLabel === t('beatAi.price') && !!p.accessibilityRole)[0];
    if (price().props.onClick) await tap(price() as never); expect(quotes()).toHaveLength(0);
    await tap(box()); expect(ticked()).toBe(true); expect(asks()).toBe(false);
    await tap(price() as never); expect(quotes()).toHaveLength(1);
});
