import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { aiPaths } from '../../src/lib/beatAi/shared';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { markOffline, markOnline } from '../../src/lib/networkState';
import { APP_CATALOGS, t } from '../../src/lib/i18n';
import en from '../../src/lib/i18n/messages/en/beatAi';
import { asset, beatId, client, deferred, doc, files, id, owner, quote, row } from './fixtures';
import type { AiDoc, Op, Pending, Quote } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: jest.fn(() => true), hasAgreed: jest.fn(async () => true), ensure: jest.fn(async () => undefined) };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

let root: Root, spoken: string[];
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    spoken = []; jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(text => { spoken.push(text); });
    markOnline(); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); markOnline(); jest.useRealTimers(); });

type Region = Record<string, unknown> & { id: string; start: number };
const part = (region: string, track: string, start: number, assetId = 'a0'): { track: string; region: Region } =>
    ({ track, region: { id: region, start, length: 3840, assetId, phaseSec: 0, reverse: false } });
function songs(parts = [part('r8', 'Audio 2', 0)], source = 'song'): AiDoc {
    const base = doc(), names = [...new Set(parts.map(p => p.track))];
    return { ...base, assets: { a0: { ...asset, source, name: 'Harbour lights' } as AiDoc['assets'][string], a1: { ...asset, name: 'Night train' } },
        tracks: names.map(name => ({ ...base.tracks[0], id: `t${name.slice(-1)}`, kind: 'audio', name, regions: parts.filter(p => p.track === name).map(p => p.region) })) as unknown as AiDoc['tracks'] };
}
const nodes = (match: (props: Record<string, unknown>) => boolean) => root.container.queryAll(n => match(n.props));
const button = (label: string) => nodes(p => p.accessibilityLabel === label && typeof p.onClick === 'function')[0];
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const tap = async (node: { props: Record<string, any> }) => { await act(async () => { node.props.onClick({ nativeEvent: {} }); }); await flush(); };
const shows = (value: string) => root.container.queryAll(n => n.children.includes(value)).length;
const off = (node: { props: Record<string, any> }) => node.props.accessibilityState?.disabled === true || node.props['aria-disabled'] === true;
const chosen = (node: { props: Record<string, any> }) => node.props.accessibilityState?.selected === true || node.props['aria-selected'] === true;

async function open(op: Op, value = songs(), options: { record?: Pending; price?: () => Promise<Quote>; state?: string; finish?: () => Promise<{ noticeKey: string; messages?: string[] }> } = {}) {
    const c = client(), storage = pendingStore(files().port);
    c.request.mockImplementation(async (path: string) => {
        if (path.endsWith(aiPaths(op, id(5)).quote)) return options.price ? options.price() : quote;
        if (path.endsWith(aiPaths(op, id(5)).submit)) return { request_id: id(9), state: 'queued' };
        if (path.endsWith(`/music/songs/${id(5)}`)) return { version_id: id(6), current_version: { id: id(6) }, actions: ['stems', 'target_stem', 'extend', 'replace_section'] };
        return { state: options.state ?? 'running' };
    });
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage, current: () => true, off: jest.fn(), finish: options.finish ?? (async () => ({ noticeKey: '' })) });
    request.open();
    if (options.record) { await storage.put(options.record); await request.resume(options.record); }
    const show = async (next: AiDoc) => { await act(async () => root.render(<BeatAiSheet request={request} client={c.client} doc={next} op={op} onClose={request.close} embedded />)); await flush(); };
    await show(value);
    const orders = () => c.request.mock.calls.filter(([path]) => path.endsWith(aiPaths(op, id(5)).submit));
    return { request, show, orders };
}
const agree = () => tap(nodes(p => p.accessibilityRole === 'checkbox' && typeof p.onClick === 'function')[0]);
const toPrice = async (label = 'Harbour lights') => { await tap(button(label)); await agree(); await tap(button(t('beatAi.price'))); };
const bass = () => t('musicTargetStems.instrument.bass');

describe('what is being paid for', () => {
    test('the chosen song and instrument are read as selected, also when the list is locked', async () => {
        await open('targetStems', songs([part('r8', 'Audio 2', 0), part('r9', 'Audio 3', 0, 'a1')]));
        await tap(button('Night train')); await tap(button(bass()));
        const check = () => { expect(chosen(button('Night train'))).toBe(true); expect(chosen(button('Harbour lights'))).toBe(false); expect(chosen(button(bass()))).toBe(true); };
        check(); await agree(); await tap(button(t('beatAi.price'))); check();
        expect(off(button('Night train'))).toBe(true);
        const opacity = (label: string) => { const style = button(label).props.style; return RN.StyleSheet.flatten(typeof style === 'function' ? style({ pressed: false }) : style).opacity; };
        expect(opacity('Night train')).toBe(1); expect(opacity('Harbour lights')).toBeLessThan(1);
    });

    test('the price names the action, the song and the instrument', async () => {
        await open('targetStems'); await tap(button(bass())); await toPrice();
        expect(shows(`${t('beatAi.targetStems')} · Harbour lights · ${bass()}`)).toBeGreaterThan(0);
    });

    test('so does the working view', async () => {
        await open('targetStems', songs(), { record: { ...row(), op: 'targetStems', prompt: '', instrument: 'bass', requestId: id(9), submitPath: aiPaths('targetStems', id(5)).submit,
            source: { songId: id(5), versionId: id(6), assetId: 'a0', asset: { ...asset, name: 'Harbour lights' } } } });
        expect(shows(`${t('beatAi.targetStems')} · Harbour lights · ${bass()}`)).toBeGreaterThan(0);
    });
});

describe('spoken messages', () => {
    test('the price and the balance are spoken once', async () => {
        await open('stems'); await toPrice(); await flush();
        const prices = spoken.filter(text => text.includes(t('beatAi.priceValue', { credits: 37 })));
        expect(prices).toHaveLength(1);
        expect(prices[0]).toContain(t('beatAi.balance', { balance: 100, after: 63 })); expect(prices[0]).toContain('Harbour lights');
    });

    test('the order says it is working and never counts the seconds', async () => {
        await open('stems'); await toPrice(); await tap(button(t('beatAi.send')));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 1200)); });
        expect(shows(t('beatAi.waiting'))).toBe(1); expect(spoken).toContain(t('beatAi.waiting'));
        const seconds = t('beatAi.elapsed', { seconds: 0 }).split(':')[0];
        expect(spoken.filter(text => text.includes(seconds))).toEqual([]);
        const live = root.container.queryAll(n => !!n.props.accessibilityLiveRegion && n.children.some(child => String(child).startsWith(seconds)));
        expect(live).toHaveLength(0);
        expect(spoken.filter(text => text.includes(t('beatAi.priceValue', { credits: 37 })))).toHaveLength(1);
    });

    test('there is a sign that the price is on its way', async () => {
        const wait = deferred<Quote>(); await open('stems', songs(), { price: () => wait.promise }); await toPrice();
        expect(shows(t('beatAi.pricing'))).toBe(1); expect(spoken).toContain(t('beatAi.pricing'));
        await act(async () => { wait.resolve(quote); }); await flush();
        expect(shows(t('beatAi.pricing'))).toBe(0); expect(button(t('beatAi.send'))).toBeDefined();
    });
});

describe('after an order that failed', () => {
    const failed = t('beatAi.failed'), spokenFailed = () => spoken.filter(text => text.includes(failed)).length;
    async function failedOrder(wait?: () => Promise<Quote>) {
        let prices = 0;
        const opened = await open('stems', songs(), { price: async () => (prices += 1) > 1 && wait ? wait() : quote, finish: async () => ({ noticeKey: '', messages: ['beatAi.failed'] }), state: 'failed' });
        await toPrice(); await tap(button(t('beatAi.send'))); await act(async () => { await opened.request.check(); }); await flush();
        expect(shows(failed)).toBe(1); expect(spokenFailed()).toBe(1); spoken.length = 0;
        return opened;
    }
    const gone = () => { expect(shows(failed)).toBe(0); expect(spokenFailed()).toBe(0); };

    test('its message is gone from the next price until the next order runs', async () => {
        const wait = deferred<Quote>(), { orders, request } = await failedOrder(() => wait.promise);
        await tap(button(t('beatAi.price'))); expect(shows(t('beatAi.pricing'))).toBe(1); gone();
        await act(async () => { wait.resolve(quote); }); await flush(); expect(button(t('beatAi.send'))).toBeDefined(); gone();
        await tap(button(t('beatAi.send'))); expect(orders()).toHaveLength(2); expect(shows(t('beatAi.waiting'))).toBe(1); gone();
        await act(async () => { await request.check(); }); await flush();
        expect(shows(failed)).toBe(1); expect(spokenFailed()).toBe(1);
    });

    test('its message is gone after a reset', async () => {
        const { request } = await failedOrder();
        await act(async () => request.reset()); expect(shows(failed)).toBe(0); expect(request.snapshot().messages).toEqual([]);
    });
});

describe('a button that is off says why', () => {
    test.each(['stems', 'targetStems'] as const)('%s offline', async op => {
        await open(op); await tap(button('Harbour lights')); await agree();
        await act(async () => markOffline());
        expect(off(button(t('beatAi.price')))).toBe(true); expect(shows(t('beatAi.offline'))).toBe(1); expect(spoken).toContain(t('beatAi.offline'));
        await act(async () => markOnline());
        expect(off(button(t('beatAi.price')))).toBe(false); expect(shows(t('beatAi.offline'))).toBe(0);
    });

    test.each(['stems', 'targetStems', 'extend'] as const)('%s without a Library song says it once and shows no empty list', async op => {
        await open(op, songs([part('r8', 'Audio 2', 0)], 'device'));
        expect(shows(t('beatAi.needsSong'))).toBe(1);
        expect(shows(t('beatAi.chooseSong'))).toBe(0); expect(shows(t('beatAi.chooseSource'))).toBe(0);
        expect(nodes(p => p.accessibilityRole === 'checkbox')).toHaveLength(0);
    });

    test('the request to choose a song stands there once, and the permission is the one from the website', async () => {
        await open('stems');
        expect(shows(t('beatAi.chooseSong'))).toBe(1);
        expect(nodes(p => p.accessibilityRole === 'checkbox' && p.accessibilityLabel === t('beatAi.rightsSeparate')).length).toBeGreaterThan(0);
    });

    test('the cycle length is not shown for actions that use the whole recording', async () => {
        const cycle = t('beatAi.cycle', { bars: 'x', seconds: 'x' }).split('x')[0];
        const lines = () => root.container.queryAll(n => n.children.some(child => String(child).startsWith(cycle))).length;
        await open('stems'); expect(lines()).toBe(0);
        await act(async () => root.unmount()); root = createRoot();
        await open('generate'); expect(lines()).toBeGreaterThan(0);
    });
});

describe('the song part changes while its price is on screen', () => {
    const other = part('r9', 'Audio 3', 0, 'a1');
    const changes: [string, AiDoc][] = [
        ['moved', songs([part('r8', 'Audio 2', 960), other])],
        ['cut shorter', songs([{ track: 'Audio 2', region: { ...part('r8', '', 0).region, length: 1920 } }, other])],
        ['put on another track', songs([part('r8', 'Audio 4', 0), other])],
        ['given another sound', songs([part('r8', 'Audio 2', 0, 'a1'), other])],
        ['deleted', songs([other])],
        ['deleted as the last one', songs([])],
    ];
    test.each(changes)('%s: the old price goes away and nothing is ordered', async (_name, next) => {
        const { show, orders, request } = await open('stems', songs([part('r8', 'Audio 2', 0), other])); await toPrice();
        const send = button(t('beatAi.send')); expect(send).toBeDefined();
        await show(next);
        expect(button(t('beatAi.send'))).toBeUndefined(); expect(request.snapshot().quote).toBeNull(); expect(shows(t('beatAi.partChanged'))).toBe(1);
        expect(orders()).toHaveLength(0);
    });

    test('a new price is for the part as it is now', async () => {
        const { show, orders, request } = await open('stems'); await toPrice();
        await show(songs([part('r8', 'Audio 2', 960)]));
        expect(chosen(button('Harbour lights'))).toBe(true);
        await tap(button(t('beatAi.price'))); expect(shows(t('beatAi.partChanged'))).toBe(0);
        await tap(button(t('beatAi.send')));
        expect(orders()).toHaveLength(1); expect(request.snapshot().record?.placement.start).toBe(960);
    });

    test('a part that changes while the price is being fetched gets no old price', async () => {
        const wait = deferred<Quote>(), { show, orders } = await open('stems', songs(), { price: () => wait.promise }); await toPrice();
        await show(songs([part('r8', 'Audio 2', 960)]));
        await act(async () => { wait.resolve(quote); }); await flush();
        expect(button(t('beatAi.send'))).toBeUndefined(); expect(orders()).toHaveLength(0);
    });

    test('a change somewhere else keeps the price', async () => {
        const { show } = await open('stems', songs([part('r8', 'Audio 2', 0), other])); await toPrice();
        await show({ ...songs([part('r8', 'Audio 2', 0), part('r9', 'Audio 3', 960, 'a1')]), title: 'New name' });
        expect(button(t('beatAi.send'))).toBeDefined(); expect(shows(t('beatAi.partChanged'))).toBe(0);
    });
});

test('every language has its own text for credits that came back and credits that will come back', () => {
    for (const own of [en, ...Object.values(APP_CATALOGS)] as Record<string, string>[]) {
        expect(own['beatAi.failed']).not.toBe(own['beatAi.refunded']);
        expect(own['beatAi.failedA']).toBe(`A: ${own['beatAi.failed']}`); expect(own['beatAi.refundedB']).toBe(`B: ${own['beatAi.refunded']}`);
    }
});
test('in Arabic the balance arrow points from the old to the new number', () => {
    expect((APP_CATALOGS.ar as Record<string, string>)['beatAi.balance']).toContain('{balance} ← {after}');
});
