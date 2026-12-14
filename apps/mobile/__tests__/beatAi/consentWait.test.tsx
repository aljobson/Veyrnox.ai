import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { BeatAiSheet } from '../../src/components/beats/ai/BeatAiSheet';
import { CONSENT_DECLINED_MESSAGE, ConsentDeclinedError } from '../../src/lib/aiConsent';
import { ReceiptRequest } from '../../src/lib/beatAi/request';
import { pendingStore } from '../../src/lib/beatAi/pending';
import { aiPaths } from '../../src/lib/beatAi/shared';
import { markOnline } from '../../src/lib/networkState';
import { t } from '../../src/lib/i18n';
import { asset, beatId, client, doc, files, id, owner, quote } from './fixtures';
import type { AiDoc, Op, Pending } from '../../src/lib/beatAi/types';

const mockConsent = { canAsk: jest.fn(() => true), hasAgreed: jest.fn(async () => true), ensure: jest.fn() };
jest.mock('../../src/lib/aiConsentStore', () => ({ get aiConsent() { return mockConsent; } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000042' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Modal, RN.ScrollView, RN.TextInput];

let root: Root, agree: () => void, refuse: (error: Error) => void;
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    markOnline(); root = createRoot();
    // The stored consent is read for as long as the test wants.
    mockConsent.ensure.mockReset().mockImplementation(() => new Promise<void>((resolve, reject) => { agree = resolve; refuse = reject; }));
});
afterEach(async () => { await act(async () => root.unmount()); });

type Node = { props: Record<string, any> };
const nodes = (match: (props: Record<string, any>) => boolean): Node[] => root.container.queryAll(n => match(n.props));
const button = (label: string) => nodes(p => p.accessibilityLabel === label && typeof p.onClick === 'function')[0];
const checkbox = () => nodes(p => p.accessibilityRole === 'checkbox' && typeof p.onClick === 'function')[0];
const field = () => nodes(p => p.accessibilityLabel === t('beatAi.prompt') && typeof p.onChangeText === 'function')[0];
const priceButton = () => nodes(p => (p.testID === 'music-ai-submit' || p.testID === 'music-ai-price') && typeof p.onClick === 'function')[0];
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
const tap = async (node: Node) => { await act(async () => { node.props.onClick({ nativeEvent: {} }); }); await flush(); };
const off = (node: Node) => node.props.accessibilityState?.disabled === true || node.props['aria-disabled'] === true;
const busy = (node: Node) => node.props.accessibilityState?.busy === true || node.props['aria-busy'] === true;
const shows = (value: string) => root.container.queryAll(n => n.children.includes(value)).length;

const key = () => t('beatAi.major', { note: 'C' }), bass = () => t('musicTargetStems.instrument.bass');
const track = (n: number, start: number, assetId: string) => ({ ...doc().tracks[0], id: `t${n}`, kind: 'audio', name: `Audio ${n}`,
    regions: [{ id: `r${n}`, start, length: 3840, assetId, phaseSec: 0, reverse: false }] });
const songs = (start = 0) => ({ ...doc(), assets: { a0: { ...asset, name: 'Harbour lights' }, a1: { ...asset, name: 'Night train' } },
    tracks: [track(1, start, 'a0'), track(2, 0, 'a1')] }) as unknown as AiDoc;

async function open(op: Op, embedded: boolean, value: AiDoc) {
    const c = client();
    c.request.mockImplementation(async (path: string) => path.endsWith(`/music/songs/${id(5)}`)
        ? { version_id: id(6), current_version: { id: id(6) }, actions: ['stems', 'target_stem', 'extend', 'replace_section'] } : quote);
    const request = new ReceiptRequest<Pending>({ owner, beatId, client: c.client, storage: pendingStore(files().port), current: () => true, off: jest.fn(), finish: async () => ({ noticeKey: '' }) });
    request.open();
    const show = async (next: AiDoc) => { await act(async () => root.render(<BeatAiSheet request={request} client={c.client} doc={next} op={op} onClose={request.close} embedded={embedded} />)); await flush(); };
    await show(value);
    const quotes = () => c.request.mock.calls.filter(([path]) => path.endsWith(aiPaths(op, id(5)).quote)).map(([, init]) => JSON.parse(init.body));
    return { show, quotes, request };
}
const write = async (text: string) => { await act(async () => field().props.onChangeText(text)); await flush(); };
async function waitingPrompt(embedded: boolean) {
    const opened = await open('generate', embedded, doc());
    await write('warm analog keys'); await tap(button(t('beatAi.keyValue', { key: key() }))); await tap(priceButton());
    expect(mockConsent.ensure).toHaveBeenCalledTimes(1);
    return opened;
}
async function waitingPart(embedded: boolean) {
    const opened = await open('targetStems', embedded, songs());
    await tap(button('Harbour lights')); await tap(button(bass())); await tap(checkbox()); await tap(priceButton());
    expect(mockConsent.ensure).toHaveBeenCalledTimes(1);
    return opened;
}
const free = () => { expect(off(priceButton())).toBe(false); expect(busy(priceButton())).toBe(false); };

describe.each([['inside the editor', true], ['as a sheet', false]])('%s, while the consent is read', (_name, embedded) => {
    test('the text and the key are fixed, and the price is for what is shown', async () => {
        const { quotes } = await waitingPrompt(embedded);
        expect(field().props.editable).toBe(false);
        expect(off(button(t('beatAi.keyValue', { key: key() })))).toBe(true); expect(off(button(t('beatAi.keyValue', { key: t('beatAi.auto') })))).toBe(true);
        expect(off(priceButton())).toBe(true); expect(busy(priceButton())).toBe(true); expect(quotes()).toHaveLength(0);
        await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(1);
        expect(JSON.stringify(quotes()[0])).toContain('warm analog keys'); expect(JSON.stringify(quotes()[0])).toContain('C Major');
        expect(button(t('beatAi.send'))).toBeDefined();
    });

    test('the part, the instrument and the permission are fixed, and the price is for what is shown', async () => {
        const { quotes } = await waitingPart(embedded);
        for (const node of [button('Harbour lights'), button('Night train'), button(bass()), button(t('musicTargetStems.instrument.drums')), checkbox(), priceButton()]) expect(off(node)).toBe(true);
        expect(busy(priceButton())).toBe(true);
        await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(1); expect(JSON.stringify(quotes()[0])).toContain('bass');
    });

    test('a second press starts nothing', async () => {
        const opened = await open('generate', embedded, doc()); await write('warm analog keys');
        const press = priceButton().props.onClick;
        await act(async () => { press({ nativeEvent: {} }); press({ nativeEvent: {} }); }); await flush();
        await act(async () => { press({ nativeEvent: {} }); }); await flush();
        expect(mockConsent.ensure).toHaveBeenCalledTimes(1); expect(off(priceButton())).toBe(true);
        await act(async () => agree()); await flush();
        expect(opened.quotes()).toHaveLength(1);
    });

    test('a song with a new tempo gets no price for the old one', async () => {
        const { show, quotes } = await waitingPrompt(embedded), song = doc();
        await show({ ...song, tempo: { ...song.tempo, bpm: song.tempo.bpm + 20 } });
        await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(0); expect(button(t('beatAi.send'))).toBeUndefined(); expect(shows(t('beatAi.partChanged'))).toBe(0); free();
        await tap(priceButton()); await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(1);
    });

    test('a part that moved gets no price, with the message for that', async () => {
        const { show, quotes } = await waitingPart(embedded);
        await show(songs(960)); await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(0); expect(shows(t('beatAi.partChanged'))).toBe(1); free();
        await tap(priceButton()); await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(1); expect(shows(t('beatAi.partChanged'))).toBe(0);
    });

    test.each([['refused', () => new ConsentDeclinedError(), CONSENT_DECLINED_MESSAGE], ['not readable', () => new Error('read'), t('common.error')]])('consent %s: the form is free again', async (_why, error, message) => {
        const { quotes } = await waitingPrompt(embedded);
        await act(async () => refuse(error())); await flush();
        expect(quotes()).toHaveLength(0); expect(shows(message)).toBeGreaterThan(0); free(); expect(field().props.editable).not.toBe(false);
        await write('soft strings'); await tap(priceButton()); await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(1); expect(JSON.stringify(quotes()[0])).toContain('soft strings');
    });

    test('a form that was closed asks for no price', async () => {
        const { quotes } = await waitingPrompt(embedded);
        await act(async () => root.unmount()); await act(async () => agree()); await flush();
        expect(quotes()).toHaveLength(0); root = createRoot();
    });
});
