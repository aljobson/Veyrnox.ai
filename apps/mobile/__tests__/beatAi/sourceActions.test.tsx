import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { aiPaths } from '../../src/lib/beatAi/shared';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { t } from '../../src/lib/i18n';
import { asset, beatId, client, doc, files, id, owner, quote, row } from './fixtures';
import type { AiDoc, Op, Pending } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: jest.fn(() => true), hasAgreed: jest.fn(async () => true), ensure: jest.fn(async () => undefined) };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

let root: Root;
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

type Part = { track: string; start: number; name: string };
function songDoc(parts: Part[] = [{ track: 'Audio 2', start: 0, name: 'Harbour lights' }]): AiDoc {
    const base = doc(), tracks = new Map<string, unknown>(), assets: AiDoc['assets'] = {};
    parts.forEach((part, index) => {
        assets[`a${index}`] = { ...asset, name: part.name };
        const track = (tracks.get(part.track) ?? { ...base.tracks[0], id: `t${part.track.slice(-1)}`, kind: 'audio', name: part.track, regions: [] }) as { regions: unknown[] };
        track.regions.push({ id: `r${index + 8}`, start: part.start, length: 3840, assetId: `a${index}`, phaseSec: 0, reverse: false });
        tracks.set(part.track, track);
    });
    return { ...base, tracks: [...tracks.values()] as AiDoc['tracks'], assets };
}
const nodes = (match: (props: Record<string, unknown>) => boolean) => root.container.queryAll(n => match(n.props));
const button = (label: string) => nodes(p => p.accessibilityLabel === label && typeof p.onClick === 'function')[0];
const tap = async (...targets: { props: Record<string, any> }[]) => {
    await act(async () => { targets.forEach(target => target.props.onClick({ nativeEvent: {} })); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
};
const shows = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
const off = (node: { props: Record<string, any> }) => node.props.accessibilityState?.disabled === true || node.props['aria-disabled'] === true;

async function open(op: Op, value = songDoc(), record?: Pending, price: typeof quote = quote) {
    const c = client(), storage = pendingStore(files().port);
    c.request.mockImplementation(async (path: string) => {
        if (path.endsWith(aiPaths(op, id(5)).quote)) return price;
        if (path.endsWith(aiPaths(op, id(5)).submit)) return op === 'stems' || op === 'targetStems' ? { request_id: id(9), state: 'queued' } : { generation_id: id(9), state: 'queued' };
        if (path.endsWith(`/music/songs/${id(5)}`)) return { version_id: id(6), current_version: { id: id(6) }, actions: ['stems', 'target_stem', 'extend', 'replace_section'] };
        throw new Error(`unexpected ${path}`);
    });
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage, current: () => true, off: jest.fn(), finish: async () => ({ noticeKey: '' }) });
    request.open();
    if (record) { await storage.put(record); await request.resume(record); }
    await act(async () => root.render(<BeatAiSheet request={request} client={c.client} doc={value} op={op} onClose={request.close} embedded />));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const calls = (path: string) => c.request.mock.calls.filter(([called]) => called.endsWith(path));
    return { quotes: () => calls(aiPaths(op, id(5)).quote), orders: () => calls(aiPaths(op, id(5)).submit) };
}
const agree = () => tap(nodes(p => p.accessibilityRole === 'checkbox' && typeof p.onClick === 'function')[0]);

describe.each(['stems', 'targetStems'] as const)('%s inside Music Studio', op => {
    test('shows a price button that waits for a song and permission', async () => {
        const { quotes } = await open(op);
        expect(nodes(p => p.testID === 'music-ai-price').length).toBeGreaterThan(0);
        expect(off(button(t('beatAi.price')))).toBe(true);
        await tap(button('Harbour lights'));
        expect(off(button(t('beatAi.price')))).toBe(true);
        await agree();
        expect(off(button(t('beatAi.price')))).toBe(false);
        expect(quotes()).toHaveLength(0);
    });

    test('shows the price before anything is ordered, and a double tap makes one order', async () => {
        const { quotes, orders } = await open(op);
        await tap(button('Harbour lights')); await agree();
        expect(button(t('beatAi.send'))).toBeUndefined();
        await tap(button(t('beatAi.price')), button(t('beatAi.price')));
        expect(quotes()).toHaveLength(1); expect(orders()).toHaveLength(0);
        expect(shows(t('beatAi.priceValue', { credits: 37 }))).toBe(true);
        expect(shows(t('beatAi.balance', { balance: 100, after: 63 }))).toBe(true);
        expect(button(t('beatAi.price'))).toBeUndefined();
        await tap(button(t('beatAi.send')), button(t('beatAi.send')));
        expect(orders()).toHaveLength(1);
        expect(JSON.parse(orders()[0][1].body)).toEqual({ quote_id: quote.quote_id, idempotency_key: 'beat-ai.00000000-0000-4000-8000-000000000042' });
    });

    test('cannot be confirmed without enough credits', async () => {
        const { orders } = await open(op, songDoc(), undefined, { ...quote, balance: 5, balance_after: -32, affordable: false });
        await tap(button('Harbour lights')); await agree(); await tap(button(t('beatAi.price')));
        expect(shows(t('beatAi.priceValue', { credits: 37 }))).toBe(true);
        expect(off(button(t('beatAi.send')))).toBe(true);
        expect(orders()).toHaveLength(0);
    });
});

test.each(['generate', 'extend', 'replace'] as const)('%s keeps one price button, in the text field', async op => {
    await open(op);
    expect(nodes(p => p.accessibilityLabel === t('beatAi.price') && typeof p.onClick === 'function')).toHaveLength(1);
    expect(nodes(p => p.testID === 'music-ai-price')).toHaveLength(0);
});

describe('the song list', () => {
    test('shows song names, not internal codes', async () => {
        await open('stems', songDoc([{ track: 'Audio 2', start: 0, name: 'Harbour lights' }, { track: 'Audio 3', start: 0, name: 'Night train' }]));
        expect(button('Harbour lights')).toBeDefined(); expect(button('Night train')).toBeDefined();
        expect(nodes(p => /\br\d+\b/.test(String(p.accessibilityLabel ?? '')))).toHaveLength(0);
    });

    test('tells parts with the same name apart by track and bar', async () => {
        await open('stems', songDoc([{ track: 'Audio 2', start: 0, name: 'Harbour lights' }, { track: 'Audio 2', start: 3840, name: 'Harbour lights' }, { track: 'Audio 3', start: 0, name: '' }]));
        const labels = nodes(p => typeof p.onClick === 'function' && /Harbour lights/.test(String(p.accessibilityLabel))).map(n => n.props.accessibilityLabel);
        expect(new Set(labels).size).toBe(2);
        for (const label of labels) expect(label).toMatch(/^Harbour lights · Audio 2 · /);
        expect(button('Audio 3')).toBeDefined();
    });

    test('an order that is picked up again names its song', async () => {
        await open('stems', songDoc(), { ...row(), op: 'stems', prompt: '', submitPath: aiPaths('stems', id(5)).submit,
            source: { songId: id(5), versionId: id(6), assetId: 'a0', asset: { ...asset, name: 'Harbour lights' } } });
        expect(shows(`${t('beatAi.stems')} · Harbour lights`)).toBe(true);
    });
});
