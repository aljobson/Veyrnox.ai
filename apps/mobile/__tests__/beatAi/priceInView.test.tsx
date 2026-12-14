import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiPanelLayout } from '../../src/components/beats/ai/BeatAiPanel';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { ConsentDeclinedError } from '../../src/lib/aiConsent';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { markOnline } from '../../src/lib/networkState';
import { t } from '../../src/lib/i18n';
import { asset, beatId, client, deferred, doc, files, id, owner, quote } from './fixtures';
import type { AiDoc, Op, Pending, Quote } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: jest.fn(() => true), hasAgreed: jest.fn(async () => true), ensure: jest.fn(async () => undefined) };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({}) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

const scrollTo = (RN.ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype.scrollTo;
let root: Root, reduced: boolean;
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    reduced = false;
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduced);
    mockConsent.ensure.mockReset().mockImplementation(async () => undefined);
    markOnline(); root = createRoot(); scrollTo.mockClear();
});
afterEach(async () => { await act(async () => root.unmount()); });

type Node = { props: Record<string, any> };
const nodes = (match: (props: Record<string, any>) => boolean): Node[] => root.container.queryAll(n => match(n.props));
const byId = (testID: string) => nodes(p => p.testID === testID)[0];
const button = (label: string) => nodes(p => p.accessibilityLabel === label && typeof p.onClick === 'function')[0];
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const tap = async (node: Node) => { await act(async () => { node.props.onClick({ nativeEvent: {} }); }); await flush(); };
const layout = (testID: string, y: number, height = 100) => act(async () => { byId(testID).props.onLayout({ nativeEvent: { layout: { x: 0, y, width: 340, height } } }); });
const shows = (value: string) => root.container.queryAll(n => n.children.includes(value)).length;
const tops = () => scrollTo.mock.calls.map(([to]) => to);

const songs = () => ({ ...doc(), assets: { a0: { ...asset, name: 'Harbour lights' } }, tracks: [{ ...doc().tracks[0], id: 't1', kind: 'audio', name: 'Audio 1',
    regions: [{ id: 'r1', start: 0, length: 3840, assetId: 'a0', phaseSec: 0, reverse: false }] }] }) as unknown as AiDoc;

// The form as it stands in the tray: the composer begins at 110, the price area at 290 inside it.
async function ready(op: Op) {
    const c = client(); let answer = deferred<Quote>(), fail: (error: Error) => void = () => undefined, live = true;
    c.request.mockImplementation((path: string) => path.endsWith(`/music/songs/${id(5)}`)
        ? Promise.resolve({ version_id: id(6), current_version: { id: id(6) }, actions: ['stems', 'target_stem', 'extend', 'replace_section'] })
        : new Promise((resolve, reject) => { fail = reject; void answer.promise.then(resolve); }));
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage: pendingStore(files().port), current: () => live, off: jest.fn(), finish: async () => ({ noticeKey: '' }) });
    request.open();
    const value = op === 'generate' ? doc() : songs();
    const show = (open = true) => act(async () => root.render(<BeatAiPanelLayout compact={false} chrome={null} context={null} magicBar={null}
        composer={open ? <BeatAiSheet request={request} client={c.client} doc={value} op={op} onClose={request.close} embedded /> : null} />));
    await show(); await flush();
    if (op !== 'generate') {
        await tap(button('Harbour lights'));
        await tap(nodes(p => p.accessibilityRole === 'checkbox' && typeof p.onClick === 'function')[0]);
    }
    if (op !== 'stems') { await act(async () => nodes(p => p.accessibilityLabel === t('beatAi.prompt') && typeof p.onChangeText === 'function')[0].props.onChangeText('warm analog keys')); await flush(); }
    await layout('music-ai-composer-slot', 110); await layout('music-ai-price-area', 290);
    expect(scrollTo).not.toHaveBeenCalled();
    return { show, request, price: () => tap(byId(op === 'stems' ? 'music-ai-price' : 'music-ai-submit')), drop: () => { live = false; },
        arrive: async () => { await act(async () => answer.resolve(quote)); await flush(); answer = deferred<Quote>(); },
        refuse: async () => { await act(async () => fail(new Error('failed'))); await flush(); } };
}

describe.each<Op>(['generate', 'extend', 'replace', 'stems'])('%s', op => {
    test('the waiting text comes into view, and then the price card', async () => {
        const { price, arrive } = await ready(op);
        await price();
        expect(shows(t('beatAi.pricing'))).toBe(1); expect(tops()).toEqual([{ y: 400, animated: true }]);
        scrollTo.mockClear(); await arrive();
        expect(button(t('beatAi.send'))).toBeDefined(); expect(tops()).toEqual([{ y: 400, animated: true }]);
    });

    test('an error in place of the price comes into view', async () => {
        const { price, refuse } = await ready(op);
        await price(); scrollTo.mockClear(); await refuse();
        expect(nodes(p => p.accessibilityRole === 'alert').length).toBeGreaterThan(0); expect(tops()).toEqual([{ y: 400, animated: true }]);
    });

    test('nothing moves after the form is closed', async () => {
        const { price, show, arrive } = await ready(op);
        await price(); scrollTo.mockClear(); await show(false); await arrive();
        await layout('music-ai-composer-slot', 60); await layout('music-ai-editor', 0, 300);
        expect(scrollTo).not.toHaveBeenCalled();
    });

    test('nothing moves for a request that was dropped', async () => {
        const { price, drop, arrive } = await ready(op);
        await price(); scrollTo.mockClear(); drop(); await arrive();
        expect(scrollTo).not.toHaveBeenCalled();
    });

    test('with Reduce Motion the panel jumps', async () => {
        reduced = true; const { price, arrive } = await ready(op);
        await price(); await arrive();
        expect(tops()).toEqual([{ y: 400, animated: false }, { y: 400, animated: false }]);
    });
});

test('a declined consent comes into view where the price would be', async () => {
    const { price } = await ready('extend');
    mockConsent.ensure.mockImplementation(async () => { throw new ConsentDeclinedError(); });
    await price();
    expect(shows(t('beatAi.pricing'))).toBe(0); expect(tops()).toEqual([{ y: 400, animated: true }]);
});

test('the card stays in view when the panel changes size, until the person touches the panel', async () => {
    const { price, arrive } = await ready('extend');
    await price(); await arrive(); scrollTo.mockClear();
    await layout('music-ai-composer-slot', 60); await layout('music-ai-editor', 0, 300); await layout('music-ai-price-area', 250, 220);
    expect(tops()).toEqual([{ y: 350, animated: true }, { y: 350, animated: true }, { y: 310, animated: true }]);
    scrollTo.mockClear(); await act(async () => byId('music-ai-editor').props.onTouchStart({ nativeEvent: {} }));
    await layout('music-ai-price-area', 270, 240);
    expect(scrollTo).not.toHaveBeenCalled();
});

test('only Confirm is a filled button next to a price', async () => {
    const { price, arrive } = await ready('generate');
    await price(); await arrive();
    const fill = (label: string) => JSON.stringify(RN.StyleSheet.flatten(button(label).props.style).backgroundColor ?? null);
    expect(fill(t('beatAi.change'))).not.toBe(fill(t('beatAi.send')));
});
