import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import Speech from '../src/app/(app)/speech';
import { TTS_VOICES, voiceAuditionScript } from '../src/lib/speech/shared';
import { ApiError } from '../src/lib/api';
import type { CatalogModel } from '../src/lib/media';
import type { JobResult } from '../src/lib/createResult';
import { plural, t, setLocaleFromDevice } from '../src/lib/i18n';
import { rawText } from '../src/lib/i18n/translate';
import { auditionBatchNote } from '../src/lib/speech/audition';
const mockRouter = { push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => false), back: jest.fn() };
const mockTitles: string[] = [];
const mockGenerateCallbacks: (() => void)[] = [];
const mockLoadCatalog = jest.fn();
const mockRequest = jest.fn(), mockRemember = jest.fn(), mockRefresh = jest.fn();
const mockApi = { request: mockRequest, getBalance: jest.fn(), stream: jest.fn() };
const mockModel: CatalogModel = { id: 'minimax-speech-2.6-hd', name: 'Speech', modality: 'text-to-speech', credits: 6, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } };
let mockCatalog: CatalogModel[], mockBalance: number | null, mockResult: JobResult, mockOwner: string;
const mockSubscribers = new Set<() => void>();
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}), Stack: { Screen: ({ options }: { options: { title: string } }) => { mockTitles.push(options.title); return null; } }, useRouter: () => mockRouter, useFocusEffect: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner, subscribeCacheUser: (fn: () => void) => { mockSubscribers.add(fn); return () => mockSubscribers.delete(fn); } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: () => mockLoadCatalog() }));
jest.mock('../src/components/speech/SpeechPricePanel', () => {
    const actual = jest.requireActual('../src/components/speech/SpeechPricePanel');
    return { SpeechPricePanel: (props: { onGenerate: () => void }) => {
        mockGenerateCallbacks.push(props.onGenerate);
        return jest.requireActual('react').createElement(actual.SpeechPricePanel, props);
    } };
});
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/lib/createResult', () => ({ useJobResult: () => mockResult, soundPassFor: () => null, refreshBalance: (...args: unknown[]) => mockRefresh(...args) }));
jest.mock('../src/lib/submittedRequests', () => ({ rememberSubmitted: (...args: unknown[]) => mockRemember(...args),
    submittedRequests: { list: async () => mockRemember.mock.calls.map(([id]) => ({ id })) } }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
jest.mock('../src/lib/celebrate', () => ({
    captureCelebrationAccount: () => jest.requireActual('../src/lib/celebrate').captureCelebrationAccount(),
    isCelebrationAccountCurrent: (token: unknown) => jest.requireActual('../src/lib/celebrate').isCelebrationAccountCurrent(token),
    noteLocalSubmission: jest.fn(), celebrateOutput: jest.fn() }));
jest.mock('../src/lib/milestoneHistory', () => ({ settleFirstMilestones: async () => {} }));
jest.mock('../src/lib/analytics/generations', () => ({ noteGenerationSubmitted: jest.fn() }));
jest.mock('../src/lib/generationProgress', () => ({ noteJobStarted: jest.fn() }));
jest.mock('../src/components/GenerationProgress', () => ({ GenerationProgress: () => null }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../src/components/library/GeneratedChip', () => ({ GeneratedChip: () => null }));
jest.mock('../src/components/KeyboardScreen', () => ({ KeyboardScreen: jest.requireActual('react-native').View }));
jest.mock('../src/components/KeyboardFormScrollView', () => ({ KeyboardFormScrollView: jest.requireActual('react-native').View }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('expo-crypto', () => { let n = 0; return { randomUUID: jest.fn(() => ['screen', 'attempt', ++n].join('-')) }; });
void [RN.View, RN.Text, RN.TextInput, RN.StyleSheet, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];
let root: Root;
const textOf = (node: TestInstance): string => node.children.map(child => typeof child === 'string' ? child : textOf(child)).join('');
const button = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === rawText(label) && typeof node.props.onClick === 'function')[0];
// The footer button carries the price: a fresh batch shows the batch price, a retry or unknown outcome the remaining maximum.
const freshLabel = (count: number, credits = count * 6) => plural('create.composer.auditionGenerateCost', credits, { count, credits });
const retryLabel = (credits: number) => plural('create.composer.auditionRetryCost', credits, { credits });
const retryPattern = new RegExp(`^${rawText(retryLabel(424242)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/424,?242/, '\\d+')}$`);
const cta = () => root.container.queryAll(node => typeof node.props.onClick === 'function' && typeof node.props.accessibilityLabel === 'string'
    && (retryPattern.test(node.props.accessibilityLabel) || node.props.accessibilityLabel === rawText(t('speech.audition.addOne'))
        || node.props.accessibilityLabel.startsWith(rawText(freshLabel(9, 9)).split('9')[0])))[0];
const ctaLabel = () => cta()?.props.accessibilityLabel;
const generate = (count = 0) => {
    if (count === 0) return button(plural('speech.generate', 6));
    if (count === 1) return button(t('speech.audition.addOne'));
    return button(freshLabel(count)) ?? (retryPattern.test(ctaLabel() ?? '') ? cta() : undefined);
};
const click = async (node: TestInstance) => { await act(async () => node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); };
const render = async () => { await act(async () => root.render(<Speech />)); };
// One-screen layout: the voice picker and audition board live in the Voice sheet, delivery settings in More.
const openSheet = async (setting: string) => click(root.container.queryAll(node => typeof node.props.onClick === 'function'
    && ((l: string) => l === rawText(setting) || l.startsWith(`${rawText(setting)}: `))(String(node.props.accessibilityLabel ?? '')))[0]);
const openVoice = () => openSheet(t('speech.voice'));
const openMore = () => openSheet(t('create.composer.more'));
const status = () => root.container.queryAll(node => node.props.testID === 'create-status', { matchDeepestOnly: true })[0];
const statusText = () => { const node = status(); return node ? textOf(node) : ''; };
const write = async (value: string) => {
    const input = root.container.queryAll(node => node.props.accessibilityLabel === t('speech.script') && typeof node.props.onChangeText === 'function')[0];
    await act(async () => input.props.onChangeText(value));
};
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    setLocaleFromDevice(['en']); mockTitles.length = 0; mockGenerateCallbacks.length = 0; mockLoadCatalog.mockReset().mockImplementation(async () => mockCatalog);
    mockRouter.replace.mockClear(); mockRouter.back.mockClear(); mockRouter.canGoBack.mockReturnValue(false);
    mockPlayers.length = 0; mockOwner = 'a'; mockSubscribers.forEach(fn => fn()); mockCatalog = [mockModel]; mockBalance = 10;
    mockResult = { state: 'queued' }; let nextJob = 0; mockRequest.mockReset().mockImplementation(async () => ({ job_id: `speech-job-${++nextJob}` }));
    mockRemember.mockReset().mockResolvedValue(undefined); mockRefresh.mockReset(); mockRouter.push.mockClear();
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); setLocaleFromDevice(['en']); });
// Real InlineMedia and AudioSeekBar, with only the native player/decorative canvas replaced.
const mockPlayers: { play: jest.Mock; pause: jest.Mock; currentTime: number; listeners: Record<string, (event: any) => void> }[] = [];
jest.mock('expo-video', () => ({
    VideoView: jest.requireActual('react-native').View,
    useVideoPlayer: () => jest.requireActual('react').useMemo(() => {
        const listeners: Record<string, (event: any) => void> = {};
        const player = { duration: 20, currentTime: 0, status: 'readyToPlay', muted: true, play: jest.fn(), pause: jest.fn(), listeners,
            addListener: (event: string, callback: (value: any) => void) => { listeners[event] = callback; return { remove: jest.fn() }; } };
        mockPlayers.push(player); return player;
    }, []),
}));
const selectedVoice = (index = 0) => {
    const voice = TTS_VOICES[index];
    return button(`${voice.label} · ${t(`speech.tone.${voice.tone}`)} · ${t(`speech.gender.${voice.gender}`)}`);
};
const add = async (index: number) => click(button(t('speech.audition.add', { voice: TTS_VOICES[index].label })));
const setupBoard = async (count: number) => {
    await render(); await write('Hello'); await openVoice(); await click(selectedVoice());
    for (let i = 0; i < count; i++) await add(i);
};
const bodies = () => mockRequest.mock.calls.map(([, init]) => JSON.parse(init.body));
test('Test selects its row, loads the shared script, closes the picker and spends/plays nothing; Generate uses that voice', async () => {
    await render(); await openVoice(); await click(selectedVoice());
    await click(button(t('speech.audition.testVoice', { voice: TTS_VOICES[2].label })));
    expect(mockRequest).not.toHaveBeenCalled(); expect(mockPlayers).toHaveLength(0);
    expect(root.container.queryAll(node => node.props.value === voiceAuditionScript()).length).toBeGreaterThan(0);
    expect(button(t('speech.audition.testVoice', { voice: TTS_VOICES[2].label }))).toBeUndefined();
    expect(selectedVoice(2)).toBeDefined();
    await click(generate());
    expect(bodies()).toHaveLength(1);
    expect(bodies()[0].inputs).toMatchObject({ prompt: voiceAuditionScript().trim(), tts_voice: TTS_VOICES[2].id });
});
test('one voice blocks Generate, two enable it; three disable additions but allow removal and clearing', async () => {
    mockBalance = 30; await setupBoard(1);
    expect(statusText()).toContain(t('speech.audition.invalidVoices'));
    expect(generate(1).props.accessibilityState.disabled).toBe(true);
    await click(generate(1)); expect(mockRequest).not.toHaveBeenCalled();
    await add(1); expect(generate(2).props.accessibilityState.disabled).toBe(false);
    expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
    await add(2);
    expect(textOf(root.container)).toContain(t('speech.audition.count', { count: 3, max: 3 }));
    const fourth = button(t('speech.audition.add', { voice: TTS_VOICES[3].label }));
    expect(fourth.props.accessibilityState.disabled).toBe(true); await click(fourth);
    expect(generate(3)).toBeDefined();
    const remove = button(t('speech.audition.remove', { voice: TTS_VOICES[1].label }));
    expect(remove.props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    await click(remove); expect(generate(2)).toBeDefined();
    await click(button(t('speech.audition.clear'))); expect(generate()).toBeDefined();
    expect(ctaLabel()).toBe(rawText(plural('speech.generate', 6)));
    expect(textOf(root.container)).toContain(t('speech.audition.count', { count: 0, max: 3 }));
});
test.each(['row', 'Test'])('changing only the single voice via %s preserves accepted and unknown board jobs', async action => {
    mockBalance = 12;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' })
        .mockImplementationOnce(async () => { mockBalance = 0; throw new ApiError(0, 'network'); })
        .mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2);
    // Test loads this same script, so neither action changes submitted batch content.
    await write(voiceAuditionScript()); await click(generate(2));
    expect(bodies()).toHaveLength(2);
    const voice = TTS_VOICES[2];
    await click(button(action === 'Test' ? t('speech.audition.testVoice', { voice: voice.label })
        : `${voice.label}, ${t(`speech.tone.${voice.tone}`)}, ${t(`speech.gender.${voice.gender}`)}`));
    expect(selectedVoice(2)).toBeDefined();
    expect(generate(2).props.accessibilityState.disabled).toBe(false);
    await click(generate(2));
    expect(bodies().map(body => body.inputs.tts_voice)).toEqual([TTS_VOICES[0].id, TTS_VOICES[1].id, TTS_VOICES[1].id]);
    expect(bodies()[2]).toEqual(bodies()[1]);
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one', 'two']);
});
test('batch shortfall blocks all submissions', async () => {
    mockBalance = 10; await setupBoard(2);
    expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
    expect(statusText()).toContain(plural('speech.shortfall', 2));
    expect(generate(2).props.accessibilityState.disabled).toBe(true);
    await click(generate(2)); expect(mockRequest).not.toHaveBeenCalled();
});
test('lost item 2 reply after 12 credits: zero-balance retry retains its key and original price, with remaining maximum separate', async () => {
    mockBalance = 12;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockImplementationOnce(async () => { mockBalance = 0; throw new ApiError(0, 'network'); }).mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2); await click(generate(2));
    expect(statusText()).toContain(auditionBatchNote(1, TTS_VOICES.slice(0, 2).map(voice => voice.id), 1, true));
    // The 12-credit batch price is replaced on the button by the 6-credit remaining maximum.
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    expect(generate(2).props.accessibilityState.disabled).toBe(false);
    await click(generate(2));
    expect(bodies().map(body => body.inputs.tts_voice)).toEqual([TTS_VOICES[0].id, TTS_VOICES[1].id, TTS_VOICES[1].id]);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
    for (const voice of TTS_VOICES.slice(0, 2)) expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: voice.label }));
    expect(button(t('speech.adjust'))).toBeDefined();
});
test.each(['script', 'settings', 'board'])('editing %s away and back after a lost reply retries only the unfinished voice with its key', async field => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'));
    await setupBoard(2); await click(generate(2));
    if (field === 'settings') {
        await openMore();
        await click(button(t('speech.increase', { label: t('speech.speed') })));
        await click(button(t('speech.decrease', { label: t('speech.speed') })));
    }
    if (field === 'board') {
        await click(button(t('speech.audition.remove', { voice: TTS_VOICES[1].label }))); await add(1);
    }
    await click(generate(2));
    expect(bodies()).toHaveLength(3);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
});
test.each([
    { count: 2, code: 'rate_limited' }, { count: 3, code: 'rate_limited' },
    { count: 2, code: 'provider_input_rejected' }, { count: 3, code: 'provider_input_rejected' },
])('$code on the last of $count voices never resends accepted voices after editing', async ({ count, code }) => {
    mockBalance = 30;
    for (let index = 0; index < count - 1; index++) mockRequest.mockResolvedValueOnce({ job_id: `accepted-${index}` });
    mockRequest.mockRejectedValueOnce(new ApiError(400, code));
    await setupBoard(count); await click(generate(count));
    await write('Changed'); await write('Hello');
    for (let index = 0; index < count - 1; index++) {
        expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: TTS_VOICES[index].label }));
    }
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    await click(generate(count));
    expect(bodies()).toHaveLength(count + 1);
    expect(bodies()[count].inputs.tts_voice).toBe(TTS_VOICES[count - 1].id);
    expect(bodies()[count].idempotency_key).not.toBe(bodies()[count - 1].idempotency_key);
    for (let index = 0; index < count - 1; index++) expect(mockRemember.mock.calls.filter(([id]) => id === `accepted-${index}`)).toHaveLength(1);
});
test('script edit and revert after a lost batch reply retains the pending key and accepted item', async () => {
    mockBalance = 12;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network')).mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2); await click(generate(2));
    mockBalance = 0; await write('Changed'); await write('Hello');
    expect(generate(2).props.accessibilityState.disabled).toBe(false);
    await click(generate(2)); expect(bodies()).toHaveLength(3); expect(bodies()[2]).toEqual(bodies()[1]);
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one', 'two']);
    for (const voice of TTS_VOICES.slice(0, 2)) expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: voice.label }));
});
test('at phone width each voice has a single full-width audio result with its own play and seek controls', async () => {
    mockBalance = 18;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockResolvedValueOnce({ job_id: 'two' }).mockResolvedValueOnce({ job_id: 'three' });
    mockResult = { state: 'succeeded', job: { state: 'succeeded', credits: 6, model_id: mockModel.id }, asset: { url: 'https://speech.invalid/mock.mp3', mime_type: 'audio/mpeg' } };
    await act(async () => root.render(<RN.View style={{ width: 320 }}><Speech /></RN.View>));
    await write('Hello'); await openVoice(); await click(selectedVoice()); await add(0); await add(1); await add(2); await click(generate(3));
    const results = root.container.queryAll(node => String(node.props.testID ?? '').startsWith('speech-audition-result-'), { matchDeepestOnly: true });
    expect(results).toHaveLength(3);
    for (const result of results) {
        expect(RN.StyleSheet.flatten(result.props.style).width).toBe('100%');
        expect(result.queryAll(node => node.props.testID === 'inline-audio-toggle' && typeof node.props.onClick === 'function')).toHaveLength(1);
        expect(result.queryAll(node => node.props.testID === 'inline-audio-position' && typeof node.props.onClick === 'function')).toHaveLength(1);
        const constrained = result.queryAll(node => {
            if (!node.props.style || typeof node.props.style === 'function') return false;
            const style = RN.StyleSheet.flatten(node.props.style);
            return style?.width === '48%' || style?.aspectRatio === 1;
        });
        expect(constrained).toHaveLength(0);
    }
    for (const voice of TTS_VOICES.slice(0, 3)) expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: voice.label }));
    // No actual media loads: exercise the real controls against isolated native-player doubles.
    const activePlayers = mockPlayers.slice(-3);
    expect(activePlayers.every(player => player.play.mock.calls.length === 0)).toBe(true);
    for (const player of activePlayers) await act(async () => player.listeners.sourceLoad({ duration: 20 }));
    const toggles = root.container.queryAll(node => node.props.testID === 'inline-audio-toggle' && typeof node.props.onClick === 'function');
    const seeks = root.container.queryAll(node => node.props.testID === 'inline-audio-position' && typeof node.props.onClick === 'function');
    for (let i = 0; i < 3; i++) {
        await click(toggles[i]); expect(activePlayers[i].play).toHaveBeenCalledTimes(1);
        await act(async () => seeks[i].props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
        expect(activePlayers[i].currentTime).toBe(10);
    }
});
test('a later preflight refusal does not misreport an earlier unknown item as definitely unstarted', async () => {
    mockBalance = 12;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network')).mockRejectedValueOnce(new ApiError(402, 'subscription_required'));
    await setupBoard(2); await click(generate(2)); await click(generate(2));
    expect(statusText()).toContain(auditionBatchNote(1, TTS_VOICES.slice(0, 2).map(voice => voice.id), 1, true));
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
});

test.each(['price_changed', 'network'])('reordered board reports the exact failing voice for %s and restores both cards', async code => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'))
        .mockRejectedValueOnce(new ApiError(code === 'network' ? 0 : 409, code))
        .mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2); await click(generate(2));
    await click(button(t('speech.audition.remove', { voice: TTS_VOICES[0].label })));
    expect(textOf(root.container)).not.toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    await add(0);
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    await click(generate(2));
    const alert = status();
    const suffix = code === 'network' ? 'may have too. Check Library.' : 'did not.';
    const message = code === 'network' ? t('form.err.network') : t('app.create.error.price_changed');
    expect(textOf(alert)).toBe(`1 of 2 auditions started; voice 1 ${suffix} ${message}`);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
    await click(generate(2));
    expect(bodies()).toHaveLength(4);
    expect(bodies()[3].idempotency_key).toBe(bodies()[1].idempotency_key);
    const results = root.container.queryAll(node => String(node.props.testID ?? '').startsWith('speech-audition-result-'), { matchDeepestOnly: true });
    expect(results.map(textOf)).toEqual([
        expect.stringContaining(t('speech.audition.result', { voice: TTS_VOICES[1].label })),
        expect.stringContaining(t('speech.audition.result', { voice: TTS_VOICES[0].label })),
    ]);
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one', 'two']);
});

test('partial A → completed B → partial A restores accepted cards and counts without duplicate history', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'));
    await setupBoard(2); await click(generate(2));
    await write('Other');
    expect(textOf(root.container)).not.toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    await click(generate(2)); await click(button(t('speech.adjust'))); await write('Hello');
    expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    mockRequest.mockRejectedValueOnce(new ApiError(0, 'network'));
    await click(generate(2));
    expect(statusText()).toContain('1 of 2 auditions started; voice 2 may have too. Check Library.');
    expect(bodies()).toHaveLength(5);
    expect(bodies()[4].idempotency_key).toBe(bodies()[1].idempotency_key);
    expect(mockRemember.mock.calls.filter(([id]) => id === 'one')).toHaveLength(1);
});

test('single mode resumes once, allows a new take after Adjust, and preserves the original board job', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'))
        .mockResolvedValueOnce({ job_id: 'another-one' }).mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2); await click(generate(2));
    mockBalance = 0; await click(button(t('speech.audition.clear')));
    const resume = button(plural('speech.generate', 0));
    expect(resume.props.accessibilityState.disabled).toBe(false); await click(resume);
    expect(bodies()).toHaveLength(2);
    await click(button(t('publishReporting.open')));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/job/[id]', params: { id: 'one', fromCreate: '1' } });
    mockBalance = 30; await click(button(t('speech.adjust'))); await click(generate());
    expect(bodies()).toHaveLength(3);
    expect(bodies()[2].idempotency_key).not.toBe(bodies()[0].idempotency_key);
    await click(button(t('publishReporting.open')));
    expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/job/[id]', params: { id: 'another-one', fromCreate: '1' } });
    await click(button(t('speech.adjust'))); await click(selectedVoice()); await add(0); await add(1);
    expect(root.container.queryAll(node => node.props.testID === 'speech-audition-result-one', { matchDeepestOnly: true })).toHaveLength(1);
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    await click(generate(2));
    expect(bodies()).toHaveLength(4);
    expect(bodies()[3].inputs.tts_voice).toBe(TTS_VOICES[1].id);
    expect(bodies()[3].idempotency_key).toBe(bodies()[1].idempotency_key);
    const cards = root.container.queryAll(node => String(node.props.testID ?? '').startsWith('speech-audition-result-'), { matchDeepestOnly: true });
    expect(cards.map(card => card.props.testID)).toEqual(['speech-audition-result-one', 'speech-audition-result-two']);
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one', 'another-one', 'two']);
    await click(button(t('speech.adjust'))); await click(generate(2));
    expect(bodies()).toHaveLength(6);
    for (const body of bodies().slice(4)) expect(bodies().slice(0, 4).map(old => old.idempotency_key)).not.toContain(body.idempotency_key);
});

test('a lost board voice in single mode reconciles with its original key at zero balance', async () => {
    mockBalance = 12;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'));
    await setupBoard(2); await click(generate(2));
    mockBalance = 0; await click(button(t('speech.audition.clear')));
    const voice = TTS_VOICES[1];
    await click(button(`${voice.label}, ${t(`speech.tone.${voice.tone}`)}, ${t(`speech.gender.${voice.gender}`)}`));
    expect(generate().props.accessibilityState.disabled).toBe(false);
    await click(generate());
    expect(bodies()).toHaveLength(3);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
});

test('unmount before acceptance records history once, and reopening resumes the partial board', async () => {
    mockBalance = 30;
    let resolve!: (value: { job_id: string }) => void;
    const response = new Promise<{ job_id: string }>(done => { resolve = done; });
    mockRequest.mockReturnValueOnce(response).mockRejectedValueOnce(new ApiError(0, 'network'));
    await setupBoard(2); await click(generate(2));
    expect(bodies()).toHaveLength(1);
    await act(async () => root.unmount());
    await act(async () => { resolve({ job_id: 'one' }); await response; });
    expect(bodies()).toHaveLength(2);
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one']);
    root = createRoot(); await setupBoard(2);
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    await click(generate(2));
    expect(bodies()).toHaveLength(3);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
    expect(mockRemember.mock.calls.filter(([id]) => id === 'one')).toHaveLength(1);
});

test('a reopened studio shows the existing error while an unmounted studio holds the account lock', async () => {
    mockBalance = 30;
    let reject!: (cause: unknown) => void;
    mockRequest.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    await setupBoard(2); await click(generate(2));
    await act(async () => root.unmount()); root = createRoot();
    await setupBoard(2); await click(generate(2));
    expect(bodies()).toHaveLength(1);
    expect(statusText()).toBe(t('form.err.default'));
    await act(async () => reject(new ApiError(0, 'network')));
    await click(generate(2));
    expect(bodies()).toHaveLength(3);
    expect(bodies()[1].idempotency_key).toBe(bodies()[0].idempotency_key);
});

test('overlapping board can make another take while the original board retains its earlier jobs', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(0, 'network'))
        .mockResolvedValueOnce({ job_id: 'two' }).mockResolvedValueOnce({ job_id: 'three' })
        .mockResolvedValueOnce({ job_id: 'another-two' }).mockResolvedValueOnce({ job_id: 'another-three' });
    await setupBoard(2); await click(generate(2));
    await click(button(t('speech.audition.remove', { voice: TTS_VOICES[0].label }))); await add(2);
    await click(generate(2));
    expect(bodies()).toHaveLength(4);
    expect(bodies()[2].idempotency_key).toBe(bodies()[1].idempotency_key);
    await click(button(t('speech.adjust'))); await click(generate(2));
    expect(bodies()).toHaveLength(6);
    for (const body of bodies().slice(4)) expect(bodies().slice(0, 4).map(old => old.idempotency_key)).not.toContain(body.idempotency_key);
    await click(button(t('speech.adjust'))); await click(selectedVoice());
    await click(button(t('speech.audition.remove', { voice: TTS_VOICES[2].label }))); await add(0);
    expect(ctaLabel()).toBe(rawText(retryLabel(0)));
    await click(generate(2));
    expect(bodies()).toHaveLength(6);
    const cards = root.container.queryAll(node => String(node.props.testID ?? '').startsWith('speech-audition-result-'), { matchDeepestOnly: true });
    expect(cards.map(card => card.props.testID)).toEqual(['speech-audition-result-two', 'speech-audition-result-one']);
    await click(button(t('speech.adjust'))); await click(generate(2));
    expect(bodies()).toHaveLength(8);
    for (const body of bodies().slice(6)) expect(bodies().slice(0, 6).map(old => old.idempotency_key)).not.toContain(body.idempotency_key);
});

test('detached completion restores finished jobs and the attached resume costs nothing', async () => {
    mockBalance = 30;
    let resolve!: (value: { job_id: string }) => void;
    const response = new Promise<{ job_id: string }>(done => { resolve = done; });
    mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockReturnValueOnce(response);
    await setupBoard(2); await click(generate(2));
    await act(async () => root.unmount()); root = createRoot(); await setupBoard(2);
    const staleGenerate = mockGenerateCallbacks.at(-1)!;
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    await act(async () => { resolve({ job_id: 'two' }); await response; });
    expect(ctaLabel()).toBe(rawText(retryLabel(0)));
    for (const voice of TTS_VOICES.slice(0, 2)) expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: voice.label }));
    await act(async () => staleGenerate());
    expect(bodies()).toHaveLength(2);
    expect(statusText()).toContain(t('form.err.default'));
    await click(generate(2));
    expect(bodies()).toHaveLength(2);
    expect(button(t('speech.adjust'))).toBeDefined();
    expect(mockRemember.mock.calls.map(([id]) => id)).toEqual(['one', 'two']);
    await click(button(t('speech.adjust'))); await click(generate(2));
    expect(bodies()).toHaveLength(4);
    expect(bodies().slice(2).map(body => body.max_charge_credits)).toEqual([6, 6]);
});

test('a detached partial acceptance updates reopened cards and remaining price without an edit', async () => {
    mockBalance = 30;
    let resolve!: (value: { job_id: string }) => void;
    const response = new Promise<{ job_id: string }>(done => { resolve = done; });
    mockRequest.mockReturnValueOnce(response).mockRejectedValueOnce(new ApiError(0, 'network'));
    await setupBoard(2); await click(generate(2));
    await act(async () => root.unmount()); root = createRoot(); await setupBoard(2);
    expect(ctaLabel()).not.toBe(rawText(retryLabel(6)));
    await act(async () => { resolve({ job_id: 'one' }); await response; });
    expect(ctaLabel()).toBe(rawText(retryLabel(6)));
    expect(textOf(root.container)).toContain(t('speech.audition.result', { voice: TTS_VOICES[0].label }));
    expect(bodies()).toHaveLength(2);
});


test('a server-corrected price applies only to its own request while work is unresolved', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' })
        .mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 8 }))
        .mockResolvedValueOnce({ job_id: 'two' });
    await setupBoard(2); await click(generate(2));
    expect(ctaLabel()).toBe(rawText(retryLabel(8)));
    await write('Other');
    expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
    await write('Hello');
    expect(ctaLabel()).toBe(rawText(retryLabel(8)));
    expect(status()).toBeUndefined();
    await click(generate(2));
    expect(bodies()).toHaveLength(3);
    expect(bodies()[2]).toMatchObject({ confirmed_credits: 8, max_charge_credits: 8, idempotency_key: bodies()[1].idempotency_key });
});

test('a different request after price_changed is shown and sent at the current catalog price', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' })
        .mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 8 }))
        .mockResolvedValueOnce({ job_id: 'other-one' }).mockResolvedValueOnce({ job_id: 'other-two' });
    await setupBoard(2); await click(generate(2));
    await write('Other');
    expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
    await click(generate(2));
    expect(bodies()).toHaveLength(4);
    for (const body of bodies().slice(2)) {
        expect(body).toMatchObject({ confirmed_credits: 6, max_charge_credits: 6 });
        expect([bodies()[0].idempotency_key, bodies()[1].idempotency_key]).not.toContain(body.idempotency_key);
    }
});

test('a second price_changed on another request keeps the first corrected price', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' })
        .mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 8 }))
        .mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 9 }));
    await setupBoard(2); await click(generate(2));
    await write('Other'); await click(generate(2));
    await write('Hello');
    expect(ctaLabel()).toBe(rawText(retryLabel(8)));
});
test('finishing another request and pressing Adjust keeps the unresolved corrected price', async () => {
    mockBalance = 30;
    mockRequest.mockResolvedValueOnce({ job_id: 'one' })
        .mockRejectedValueOnce(new ApiError(409, 'price_changed', { expected_credits: 8 }))
        .mockResolvedValueOnce({ job_id: 'other-one' }).mockResolvedValueOnce({ job_id: 'other-two' });
    await setupBoard(2); await click(generate(2));
    await write('Other'); await click(generate(2));
    await click(button(t('speech.adjust')));
    await write('Hello');
    expect(ctaLabel()).toBe(rawText(retryLabel(8)));
});

describe('one-screen footer: the primary button carries the price', () => {
    const ancestors = (node: TestInstance) => { const list: TestInstance[] = []; for (let at = node.parent; at; at = at.parent) list.push(at); return list; };
    test('a fresh 2-voice audition shows the batch price in the button and confirms 6 credits per voice', async () => {
        mockBalance = 30; await setupBoard(2);
        expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
        expect(cta().props.accessibilityState.disabled).toBe(false);
        await click(cta());
        expect(bodies().map(body => body.inputs.tts_voice)).toEqual([TTS_VOICES[0].id, TTS_VOICES[1].id]);
        expect(bodies().map(body => body.confirmed_credits)).toEqual([6, 6]);
    });
    test('a partial retry (12 credits batch, voice 1 accepted) shows the 6-credit remaining maximum', async () => {
        mockBalance = 30;
        mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockRejectedValueOnce(new ApiError(400, 'rate_limited'));
        await setupBoard(2); await click(cta());
        expect(ctaLabel()).toBe(rawText(retryLabel(6)));
        await click(cta());
        expect(bodies()).toHaveLength(3);
        expect(bodies()[2]).toMatchObject({ confirmed_credits: 6, inputs: { tts_voice: TTS_VOICES[1].id } });
    });
    test('an unknown-outcome retry shows the remaining maximum and resends with the same key', async () => {
        mockBalance = 30;
        mockRequest.mockRejectedValueOnce(new ApiError(0, 'network'));
        await setupBoard(2); await click(cta());
        expect(bodies()).toHaveLength(1);
        expect(ctaLabel()).toBe(rawText(retryLabel(12)));
        await click(cta());
        expect(bodies()[1].idempotency_key).toBe(bodies()[0].idempotency_key);
    });
    test('the shortfall decision uses the payable amount, not the displayed maximum', async () => {
        mockBalance = 12;
        mockRequest.mockResolvedValueOnce({ job_id: 'one' }).mockImplementationOnce(async () => { mockBalance = 0; throw new ApiError(0, 'network'); });
        await setupBoard(2); await click(cta());
        // Up to 6 credits may still be charged, but the lost item is already paid for: nothing payable, no shortfall.
        expect(ctaLabel()).toBe(rawText(retryLabel(6)));
        expect(cta().props.accessibilityState.disabled).toBe(false);
        expect(statusText()).not.toContain(plural('speech.shortfall', 6));
        // A really different batch is payable in full: 12 credits against a zero balance.
        await write('Different');
        expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
        expect(cta().props.accessibilityState.disabled).toBe(true);
        expect(statusText()).toContain(plural('speech.shortfall', 12));
    });
    test('the button sits in the pinned footer, outside the scrolling form', async () => {
        await render(); await write('Hello');
        const input = root.container.queryAll(node => node.props.accessibilityLabel === t('speech.script') && typeof node.props.onChangeText === 'function')[0];
        expect(ancestors(input).some(node => node.props.keyboardShouldPersistTaps === 'handled')).toBe(true);
        const footerButton = cta();
        expect(footerButton.props.accessibilityLabel).toBe(rawText(plural('speech.generate', 6)));
        expect(ancestors(footerButton).some(node => node.props.keyboardShouldPersistTaps === 'handled')).toBe(false);
        // The footer and the scrolling form are siblings under the screen.
        expect(ancestors(footerButton).some(node => node.children.some(child => typeof child !== 'string' && child.props.keyboardShouldPersistTaps === 'handled'))).toBe(true);
    });
    test('no separate price card, balance line or receipt text in the default state', async () => {
        await render(); await write('Hello');
        const text = textOf(root.container);
        for (const removed of [plural('speech.price', 6), plural('speech.balance', 10), t('speech.balanceUnknown'), t('speech.refund')]) expect(text).not.toContain(removed);
        expect(text.match(/credits?\b/g)).toEqual(['credits']); // only the button label
        await openVoice(); await click(selectedVoice()); await add(0); await add(1);
        const board = textOf(root.container);
        expect(board).not.toContain(plural('speech.audition.price', 2, { unit: 6, total: 12 }));
        expect(board).not.toContain(plural('speech.audition.remaining', 12));
        expect(ctaLabel()).toBe(rawText(freshLabel(2, 12)));
    });
});
