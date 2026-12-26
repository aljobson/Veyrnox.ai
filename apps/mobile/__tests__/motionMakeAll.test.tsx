import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import MotionTemplatePage from '../src/app/(app)/templates/motion/[id]';
import { ApiError } from '../src/lib/api';
import { localSubmission } from '../src/lib/celebrate';
import { t } from '../src/lib/i18n';
import { MOTION_TEMPLATES, motionShots } from '../src/lib/motionTemplates';
import type { CatalogModel } from '../src/lib/media';

const mockCreate = jest.fn(), mockConsent = jest.fn(), mockShortfall = jest.fn(), mockFresh = jest.fn();
let mockField: any, mockResults: Record<string, any> = {}, mockBalance: number | null = 500, mockFree: Record<string, number> = {}, mockUser = 'me';
const switchAccount = (user: string) => act(async () => { mockUser = user; [...jest.requireMock('../src/lib/appCache').listeners].forEach((fn: any) => fn()); });
const mockApi = { getBalance: async () => ({ balance: 1 }) };
jest.mock('expo-crypto', () => { let n = 0; return { randomUUID: () => `key-${++n}` }; });
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children, useRouter: () => ({ push: jest.fn() }), useLocalSearchParams: () => ({ id: 'first-light' }), useFocusEffect: () => {} }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/lib/appCache', () => { const listeners = new Set(); return { ...jest.requireActual('../src/lib/appCache'), listeners, getCacheUser: () => mockUser, subscribeCacheUser: (fn: any) => { listeners.add(fn); return () => { listeners.delete(fn); }; } }; });
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: (...a: any[]) => mockConsent(...a), hasAgreed: async () => true } }));
jest.mock('../src/lib/paywallPrompt', () => ({ requestShortfall: (...a: any[]) => mockShortfall(...a) }));
jest.mock('../src/lib/freeAllowance', () => ({ ...jest.requireActual('../src/lib/freeAllowance'), fetchFreeAllowance: () => mockFresh() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: mockFree, loading: false }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: async (cb: any) => { cb([mockVeo]); return [mockVeo]; }, mediaApi: () => ({ createGeneration: mockCreate }) }));
jest.mock('../src/components/ui', () => ({ ...jest.requireActual('../src/components/ui'), TextField: (props: any) => { mockField = props; return null; } }));
jest.mock('../src/components/templates/TemplateAutoPreview', () => ({ TemplateAutoPreview: () => null }));
jest.mock('../src/components/create/CreateResult', () => ({ CreateResult: (props: any) => { mockResults[props.batch.ids[0]] = props; return null; } }));
void [RN.View, RN.Text, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.AppState];

const mockVeo: CatalogModel = { id: 'veo', name: 'Veo Lite', modality: 'text-to-video', credits: 23, gated: false, durations: [5], capabilities: { inputs: { prompt: { max: 3500 }, aspect_ratio: { values: ['9:16', '16:9'] } } } };
const shots = motionShots(MOTION_TEMPLATES[0], '');
const all = t('motionTemplates.makeAll', { count: 3, credits: 69 });
const rest = (credits: number) => t('motionTemplates.makeRest', { credits });
let root: Root, users = 0; // Each test is its own account, so no run is left over from the one before.
const buttons = (label: string) => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const press = (label: string) => act(async () => buttons(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const text = () => JSON.stringify(root.container.queryAll((n) => n.children.some((c) => typeof c === 'string')).map((n) => n.children.join('')));
const sent = () => mockCreate.mock.calls.map(([request]) => request);
const open = () => act(async () => root.render(<MotionTemplatePage />));
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockCreate.mockReset(); mockConsent.mockReset(); mockConsent.mockResolvedValue(undefined); mockFresh.mockReset(); mockFresh.mockResolvedValue({});
    mockUser = `user-${++users}`; mockResults = {}; mockBalance = 500; mockFree = {}; root = createRoot();
    let n = 0; mockCreate.mockImplementation(async () => ({ job_id: `job-${++n}` }));
});
afterEach(async () => { await act(async () => root.unmount()); });

test('one press makes every shot, each with its own words, key and price ceiling, and shows each result', async () => {
    await open(); await press(all);
    expect(sent().map((r) => r.extraInputs.prompt)).toEqual(shots.map((s) => s.prompt));
    expect(new Set(sent().map((r) => r.idempotencyKey)).size).toBe(3);
    for (const r of sent()) expect(r).toMatchObject({ modelId: 'veo', durationSeconds: 5, confirmedCredits: 23, maxCharge: 23, analyticsKind: 'video', extraInputs: { aspect_ratio: '9:16' } });
    expect(Object.keys(mockResults)).toEqual(['job-1', 'job-2', 'job-3']);
    expect(mockResults['job-2'].batch).toMatchObject({ kind: 'video', aspect: '9:16', modelId: 'veo' });
    expect(buttons(all)).toHaveLength(0);
});

test('the shots of one press are announced together, and a shot made again is announced alone', async () => {
    await open(); await press(all);
    const groups = ['job-1', 'job-2', 'job-3'].map((id) => mockResults[id].batch.group);
    expect(groups.map(({ size, index }) => [size, index])).toEqual([[3, 0], [3, 1], [3, 2]]);
    expect(new Set(groups.map(({ id }) => id)).size).toBe(1);
    expect(localSubmission('job-2')).toMatchObject({ momentId: groups[0].id, size: 3, index: 1, modelId: 'veo', prompt: shots[1].prompt });
    await act(async () => { mockResults['job-2'].onTerminal('failed'); });
    await press(rest(23));
    expect(mockResults['job-4'].batch.group).toMatchObject({ size: 1, index: 0 });
    expect(mockResults['job-4'].batch.group.id).not.toBe(groups[0].id);
});

test('a lost reply is retried with the same key, and shots already sent are not sent again', async () => {
    mockCreate.mockResolvedValueOnce({ job_id: 'a' }).mockRejectedValueOnce(new ApiError(0, 'network'));
    await open(); await press(all);
    expect(text()).toContain(t('form.err.network'));
    expect(mockField.editable).toBe(false); // Changing the words here would drop the key of a shot that may have been charged.
    expect(buttons(t('libraryCreate.newGeneration'))).toHaveLength(0);
    await press(rest(46));
    expect(sent()).toHaveLength(4);
    expect(sent()[2].idempotencyKey).toBe(sent()[1].idempotencyKey);
    expect(sent().slice(2).map((r) => r.extraInputs.prompt)).toEqual([shots[1].prompt, shots[2].prompt]);
});

test('a shot that fails while being made is made again alone, with a new key and its own price', async () => {
    await open(); await press(all);
    await act(async () => { mockResults['job-1'].onTerminal('succeeded'); mockResults['job-2'].onTerminal('failed'); mockResults['job-3'].onTerminal('succeeded'); });
    await press(rest(23));
    expect(sent()).toHaveLength(4);
    expect(sent()[3].extraInputs.prompt).toBe(shots[1].prompt);
    expect(sent().slice(0, 3).map((r) => r.idempotencyKey)).not.toContain(sent()[3].idempotencyKey);
    expect(mockResults['job-4']).toBeDefined();
    expect(buttons(rest(23))).toHaveLength(0);
});

test('a changed price is shown and confirmed before anything more is charged', async () => {
    mockCreate.mockReset(); mockCreate.mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 30 })).mockResolvedValue({ job_id: 'x' });
    await open(); await press(all);
    expect(sent()).toHaveLength(1);
    expect(text()).not.toContain(t('motionTemplates.cost', { credits: 23, count: 3, total: 69 }));
    await press(t('app.create.confirmPrice', { credits: '90' }));
    expect(sent().slice(1).map((r) => [r.confirmedCredits, r.maxCharge])).toEqual([[30, 30], [30, 30], [30, 30]]);
});

test('free creations come off the total and each is used once', async () => {
    mockFree = { veo: 1 };
    await open(); await press(t('motionTemplates.makeAll', { count: 3, credits: 46 }));
    expect(sent().map((r) => r.maxCharge)).toEqual([0, 23, 23]);
});

test('without enough credits for every shot nothing is sent, and the person can buy credits', async () => {
    mockBalance = 50;
    await open(); await press(all);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(text()).toContain(t('form.err.insufficient'));
    await press(t('lowBalance.buy'));
    expect(mockShortfall).toHaveBeenCalledWith('video', 50);
    expect(buttons(t('motionTemplates.makeShot', { number: 1 }))).toHaveLength(1);
});

test('saying no to sharing sends nothing', async () => {
    mockConsent.mockRejectedValue(new ApiError(400, 'consent_declined'));
    await open(); await press(all);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(buttons(all)).toHaveLength(1);
});

test('two quick presses make one set', async () => {
    await open();
    await act(async () => { const button = buttons(all)[0]; const event = { nativeEvent: {}, currentTarget: 1, target: 1 }; button.props.onClick(event); button.props.onClick(event); });
    expect(mockCreate).toHaveBeenCalledTimes(3);
});

test('starting again unlocks the words and offers a full new set', async () => {
    await open(); await press(all);
    expect(mockField.editable).toBe(false);
    await press(t('libraryCreate.newGeneration'));
    expect(mockField.editable).toBe(true);
    await act(async () => mockField.onChangeText('My red kettle'));
    await press(all);
    expect(sent().slice(3).every((r) => r.extraInputs.prompt.startsWith('My red kettle.'))).toBe(true);
});

test('a change of account drops the results', async () => {
    await open(); await press(all);
    await switchAccount('someone-else');
    expect(buttons(all)).toHaveLength(1);
});

test('a change of account while sending stops the rest and shows nothing of the first account', async () => {
    let answer: (value: any) => void = () => {};
    mockCreate.mockReset(); mockCreate.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await open(); await press(all);
    await switchAccount('someone-else');
    await act(async () => answer({ job_id: 'theirs' }));
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockResults.theirs).toBeUndefined();
    expect(buttons(all)).toHaveLength(1);
});

const reopen = async () => { await act(async () => root.unmount()); mockResults = {}; root = createRoot(); await open(); };

test('leaving while the shots are being sent and coming back shows the same run, and sends nothing twice', async () => {
    let answer: (value: any) => void = () => {};
    mockCreate.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await open(); await press(all); await reopen();
    expect(buttons(all)[0].props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await press(all);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    await act(async () => answer({ job_id: 'first' }));
    expect(mockCreate).toHaveBeenCalledTimes(3);
    expect(Object.keys(mockResults)).toHaveLength(3);
    expect(mockResults.first).toBeDefined();
});

test('coming back shows the words the shots were made with, and starting again keeps them', async () => {
    await open(); await act(async () => mockField.onChangeText('My red kettle')); await press(all); await reopen();
    expect(mockField).toMatchObject({ value: 'My red kettle', editable: false });
    await press(t('libraryCreate.newGeneration'));
    expect(mockField).toMatchObject({ value: 'My red kettle', editable: true });
});

test('leaving after a lost reply keeps the key of the shot that may have been charged', async () => {
    mockCreate.mockResolvedValueOnce({ job_id: 'a' }).mockRejectedValueOnce(new ApiError(0, 'network'));
    await open(); await press(all); await reopen();
    await press(rest(46));
    expect(sent()).toHaveLength(4);
    expect(sent()[2].idempotencyKey).toBe(sent()[1].idempotencyKey);
});

test('too few credits after a lost reply still offers credits, and the retry stays possible', async () => {
    mockCreate.mockReset(); mockCreate.mockRejectedValueOnce(new ApiError(0, 'network')).mockRejectedValueOnce(new ApiError(402, 'insufficient_credits')).mockResolvedValue({ job_id: 'x' });
    await open(); await press(all);
    expect(buttons(t('lowBalance.buy'))).toHaveLength(0);
    await press(all); // Nothing has started yet, so it still offers every shot.
    expect(buttons(t('lowBalance.buy'))).toHaveLength(1);
    await press(all);
    expect(sent().slice(0, 3).map((r) => r.idempotencyKey)).toEqual(Array(3).fill(sent()[0].idempotencyKey));
    expect(buttons(t('lowBalance.buy'))).toHaveLength(0);
});

test('a price that changes after the first shot is confirmed for the other two only', async () => {
    mockCreate.mockReset(); mockCreate.mockResolvedValueOnce({ job_id: 'a' }).mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 30 })).mockResolvedValueOnce({ job_id: 'b' }).mockResolvedValueOnce({ job_id: 'c' });
    await open(); await press(all);
    await press(t('app.create.confirmPrice', { credits: '60' }));
    expect(sent()).toHaveLength(4);
    expect(sent().slice(2).map((r) => r.maxCharge)).toEqual([30, 30]);
});
