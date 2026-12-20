import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { CharacterPanel } from '../src/components/CharacterPanel';
import { SourcePicker } from '../src/components/SourcePicker';
import { templateParams } from '../src/lib/templateHandoff';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { stageCreativeSourceHandoff, readCreativeSourceHandoff } from '../src/lib/creativeSourceHandoff';
import { buildCharacterPrompt } from '../src/lib/oddlingsBuilder';
import { t } from '../src/lib/i18n';
import { loadDraft, restoreSignupDraft, saveDraft } from '../src/lib/createDraftStore';
import * as cacheModule from '../src/lib/appCache';
import { appCache, bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { english } from '../src/lib/i18n/binding';
import { claimSignupDraft } from '../src/lib/signupClaim';
import { forgetSignupDraft, pendingSignupDraft, resolveSignupRecord, settleSignupDecision, writeSignupDraft } from '../src/lib/signupDraft';
import { isCreateButton } from './fixtures/createButton';
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockRun = jest.fn();
let mockApi = {};
const mockFetchScene = jest.fn();
jest.mock('../src/lib/swapScenes', () => ({ ...jest.requireActual('../src/lib/swapScenes'), fetchSwapScene: (...args: unknown[]) => mockFetchScene(...args) }));
let mockFocused = true;
let mockParams: Record<string,string>;
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => mockFocused ? effect() : undefined, [effect, mockFocused]); }, Stack: { Screen: ({ options }: any) => options?.headerRight?.() ?? null }, useRouter: () => ({ replace: mockReplace, push: mockPush }), useLocalSearchParams: () => mockParams }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ beginSessionTask: () => ({ user: 'A', current: () => true }), api: mockApi }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
let mockBalance = 1000;
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({ restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/generationSubmit', () => ({ ...jest.requireActual('../src/lib/generationSubmit'), createGenerationSubmit: () => ({ ...jest.requireActual('../src/lib/generationSubmit').createGenerationSubmit(), run: mockRun }) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: jest.fn(() => null) }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: jest.fn(() => null) }));
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///test.jpg', mimeType: 'image/jpeg', fileSize: 1000 }] }),
    UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } })); // agreed: Create asks before sending
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];
let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const video: CatalogModel = { id: 'wan-2.5-kie', name: 'Wan', modality: 'text-to-video', credits: 2, gated: false, durations: [5,10], capabilities: { inputs: { prompt: { max: 800 }, aspect: { values: ['9:16','16:9'] } } } };
const input = () => root.container.queryAll(n => n.props.accessibilityLabel === t('mobile.prompt'))[0];
beforeEach(async () => {
    mockApi = {}; mockFetchScene.mockReset(); mockBalance = 1000;
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('create-owner', createCache(storage), storage, createMemoryStorage()); mockFocused = true;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockReplace.mockClear(); mockPush.mockClear(); mockRun.mockReset().mockImplementation(async (_api: unknown, _request: unknown, _count: number, onStarted?: (n: number) => void, onJob?: (id: string, index: number) => void) => { onStarted?.(1); onJob?.('job', 0); return 'job'; }); jest.mocked(CharacterPanel).mockClear();
    mockParams = { modelId: video.id, prompt: 'A quiet original scene', duration: '5' };
    jest.mocked(fetchCatalog).mockResolvedValue([video]);
});
afterEach(async () => { await act(async () => root.unmount()); });
const render = async () => act(async () => root.render(<Create />));

test('a reference template handoff renders video and two-picture slots with its needs on the image slot', async () => {
    const needs = 'One video (3–10 s, at least 720p) and two reference pictures';
    const model: CatalogModel = { ...video, id: 'kling-o1-reference', name: 'Kling O1 · Reference', capabilities: {
        inputs: { prompt: { max: 2000 } }, media: {
            video: { required: true, minSeconds: 3, maxSeconds: 10, minSide: 720, maxSide: 2160 },
            image: { required: true, maxFiles: 2, label: 'Reference pictures' },
        },
    } };
    mockParams = { ...mockParams, modelId: model.id, ...templateParams({ title: 'Paper Landscape', needs, posterUrl: null }) };
    jest.mocked(fetchCatalog).mockResolvedValue([model]);
    jest.mocked(SourcePicker).mockClear();
    await render();
    const props = jest.mocked(SourcePicker).mock.calls.map(([props]) => props);
    const image = props.find(props => props.slot.slot === 'image');
    const clip = props.find(props => props.slot.slot === 'video');
    expect(image?.slot).toMatchObject({ required: true, maxFiles: 2, label: 'Reference pictures' });
    expect(image?.hint).toBe(t('create.template.needs', { what: needs }));
    expect(clip?.slot).toMatchObject({ required: true, minSeconds: 3, maxSeconds: 10, minSide: 720, maxSide: 2160 });
    expect(clip?.hint).toBeUndefined();
});
function handoff(extra: object, recipe = 'faceless-reel') {
    mockParams.recipe = recipe;
    mockParams.sourceHandoff = stageCreativeSourceHandoff({ recipe, modelId: mockParams.modelId, uploaded: {}, fromLibrary: {}, ...extra });
}
test('image prompt models enable the panel with sanitized picks', async () => {
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, modality: 'text-to-image' }]);
    handoff({ picks: { character_type: 'Human', evil: 'discard' } },'oddlings'); await render();
    // The character panel lives in the More sheet.
    await act(async () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('create.composer.more'))[0].props.onClick(event));
    expect(jest.mocked(CharacterPanel).mock.calls.at(-1)?.[0]).toMatchObject({ on: true, picks: { character_type: 'Human' } });
    expect(input().props.value).toBe(mockParams.prompt);
});
test('other models preserve picks by building the opening prompt', async () => {
    handoff({ picks: { character_type: 'Human', evil: 'discard' } },'oddlings'); await render();
    expect(input().props.value).toBe(buildCharacterPrompt(mockParams.prompt,{character_type:'Human'}));
    expect(CharacterPanel).not.toHaveBeenCalled();
});
test.each([{ duration:'5', hand:true, sound:true, follow:true },{ duration:'10', hand:true, sound:true, follow:false },{ duration:'5', hand:false, sound:true, follow:false },{ duration:'5', hand:true, sound:false, follow:false }])('single successful submit uses followup only for the qualified handoff: %s', async c => {
    mockParams.duration = c.duration;
    if (c.hand) handoff(c.sound ? { followup: 'generated-sound' } : {});
    await render();
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    expect(generate.props.accessibilityState.disabled).toBe(false);
    await act(async () => generate.props.onClick(event));
    expect(mockRun).toHaveBeenCalled();
    // Results stay on Create (library-create-a); only the qualified Faceless Reel clip opens its job page for the sound step.
    if (c.follow) expect(mockReplace).toHaveBeenCalledWith({ pathname:'/job/[id]',params:{id:'job',followup:'faceless-sound'} });
    else expect(mockReplace).not.toHaveBeenCalled();
});
// m3c AC14: a Faceless Reel that wants generated sound says up front when the clip is longer than the sound step takes.
test.each([{ duration: '10', hand: true, sound: true, note: true }, { duration: '5', hand: true, sound: true, note: false }, { duration: '10', hand: true, sound: false, note: false }, { duration: '10', hand: false, sound: true, note: false }])('the sound-pass length note shows only for a long generated-sound reel: %s', async c => {
    mockParams.duration = c.duration;
    if (c.hand) handoff(c.sound ? { followup: 'generated-sound' } : {});
    await render();
    const note = root.container.queryAll(n => n.props.children === t('facelessReel.soundPassDuration'));
    if (c.note) expect(note.length).toBeGreaterThan(0); else expect(note).toHaveLength(0);
});
// m3c F1: the note never hides what blocks Generate, such as Buy credits or a too-long prompt.
test.each([{ blocker: 'balance' }, { blocker: 'prompt' }])('the sound-pass note ranks below a blocking reason: %s', async c => {
    mockParams.duration = '10'; handoff({ followup: 'generated-sound' });
    if (c.blocker === 'balance') mockBalance = 0; else mockParams.prompt = 'x'.repeat(801);
    await render();
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    // A short balance allows an explicit offer request. Invalid prompts still block Create.
    expect(generate.props.accessibilityState.disabled).toBe(c.blocker === 'prompt');
    expect(root.container.queryAll(n => n.props.children === t('facelessReel.soundPassDuration'))).toHaveLength(0);
    if (c.blocker === 'balance') {
        expect(root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('lowBalance.buy')).length).toBeGreaterThan(0);
    } else {
        const reasons = ['topicTooLong', 'promptTooLong', 'productPromptTooLong'].map(key => t(`public.TemplateRecipe.${key}`, { count: 801, max: 800 }));
        expect(root.container.queryAll(n => reasons.includes(n.props.children)).length).toBeGreaterThan(0);
    }
});
test.each([['9:16', '9:16'], ['unsupported', '16:9']])('Film Studio aspect %s opens as %s', async (aspect, expected) => {
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, capabilities: { inputs: { prompt: { max: 800 }, aspect_ratio: { values: ['9:16', '16:9'] } } } }]);
    mockParams.aspect = aspect; await render();
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    await act(async () => generate.props.onClick(event));
    expect(mockRun.mock.calls[0][1].extraInputs.aspect_ratio).toBe(expected);
});


test('a valid aspect parameter also wins over a restored draft', async () => {
    jest.mocked(fetchCatalog).mockResolvedValue([{ ...video, capabilities: { inputs: { prompt: { max: 800 }, aspect_ratio: { values: ['9:16', '16:9'] } } } }]);
    delete mockParams.prompt; mockParams.aspect = '9:16';
    jest.mocked(loadDraft).mockResolvedValueOnce({ v: 1, modelId: video.id, prompt: 'Restored scene', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '' } as any);
    await render();
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    await act(async () => generate.props.onClick(event));
    expect(mockRun.mock.calls[0][1].extraInputs.aspect_ratio).toBe('9:16');
});

test('Create initialization finishes after blur and is ready when focused again', async () => {
    let finish!: (models: CatalogModel[]) => void;
    jest.mocked(fetchCatalog).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await render(); mockFocused = false; await render();
    await act(async () => finish([video]));
    mockFocused = true; await render();
    expect(input().props.value).toBe(mockParams.prompt);
    expect(root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel)).length).toBeGreaterThan(0);
});
const templatesEntry = () => root.container.queryAll(n => n.props.accessibilityLabel === t('label.Templates'));

test('a bare form offers Templates and opens the gallery', async () => {
    await render();
    expect(templatesEntry()).toHaveLength(1);
    await act(async () => templatesEntry()[0].props.onClick(event));
    expect(mockPush).toHaveBeenCalledWith('/create/presets');
});
test('a form opened from a template does not offer Templates', async () => {
    mockParams = { ...mockParams, ...templateParams({ title: 'Paper Landscape', needs: null, posterUrl: null }) };
    await render();
    expect(templatesEntry()).toHaveLength(0);
});
test('Templates goes away once a result arrives', async () => {
    await render();
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    await act(async () => generate.props.onClick(event));
    expect(mockRun).toHaveBeenCalled();
    expect(templatesEntry()).toHaveLength(0);
});

test('QA-003: an accepted switch keeps the template without claiming an automatic change', async () => {
    const other = { ...video, id: 'image-edit', name: 'Image Edit' };
    jest.mocked(fetchCatalog).mockResolvedValue([video, other]);
    const template = { tid: 'paper', ...templateParams({ title: 'Paper', needs: null, posterUrl: null }) };
    mockParams = { ...mockParams, ...template, modelId: other.id, tmodel: video.id, switched: '1' };
    await render();
    expect(root.container.queryAll(n => n.children.includes(t('create.template.label'))).length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.children.includes(t('handoff.switchedModel', { model: 'Image Edit' }))).length).toBe(0);
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    mockRun.mockImplementation(async () => undefined);
    await act(async () => generate.props.onClick(event));
    expect(mockRun.mock.calls.at(-1)?.[1].preset).toBeUndefined();
});

test('QA-007: with a reference there is no rights tick and no Change model control', async () => {
    jest.mocked(fetchCatalog).mockResolvedValue([video]);
    handoff({ references: [{ slot: 'image', origin: 'asset', asset_id: 'ref-1' }], rightsConfirmed: false });
    await render();
    const text = (key: string) => root.container.queryAll(n => n.children.includes(t(key))).length;
    expect(text('create.workspace.rightsNeeded')).toBe(0);
    expect(text('chat.model.change')).toBe(0);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')).toHaveLength(0);
});


test.each([false, true])('API identity refresh preserves model, photos and uploads (scene=%s)', async sceneMode => {
    const selected = { ...video, id: 'swap-recast', capabilities: { inputs: { prompt: { max: 1000 } }, media: { image: { required: true, maxFiles: 1 } } } };
    jest.mocked(fetchCatalog).mockResolvedValue([selected]);
    mockParams = { modelId: selected.id, ...(sceneMode ? { swap: 'scene-a' } : {}) };
    mockFetchScene.mockResolvedValue({ id: 'scene-a', swapOffer: selected.id, people: 1, credits: 134, durationSeconds: 5 });
    await render();
    const picked = [{ slot: 'image' as const, origin: 'upload' as const, key: 'uploads/owner/photo.jpg' }];
    const picker = () => jest.mocked(SourcePicker).mock.calls.at(-1)![0];
    await act(async () => { picker().onReferences!(picked); });
    await act(async () => { picker().onBusy?.(true); });
    const reads = jest.mocked(fetchCatalog).mock.calls.length, sceneReads = mockFetchScene.mock.calls.length;
    mockApi = { refreshed: true };
    await render();
    expect(jest.mocked(fetchCatalog)).toHaveBeenCalledTimes(reads);
    expect(mockFetchScene).toHaveBeenCalledTimes(sceneReads);
    expect(picker().references).toEqual(picked);
    const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    expect(generate.props.accessibilityState.disabled).toBe(true);
    await act(async () => { picker().onBusy?.(false); });
    // The mounted form's next request still belongs to the selected model.
    const readyGenerate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    await act(async () => readyGenerate.props.onClick(event));
    expect(mockRun.mock.calls.at(-1)?.[1]).toMatchObject({ modelId: selected.id, references: picked, sourceRights: true });
});

test('a signup arrival wins in the real form and only a second Generate press submits and retires it', async () => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    const write = jest.spyOn(appCache, 'write').mockResolvedValue();
    try {
        await forgetSignupDraft();
        await writeSignupDraft({ kind: 'video', modelId: video.id, prompt: 'Words kept before signup' });
        await claimSignupDraft('create-owner', () => true);
        await resolveSignupRecord('create-owner', true, () => true); settleSignupDecision('create-owner');
        mockParams = { modelId: video.id };
        jest.mocked(restoreSignupDraft).mockImplementationOnce(jest.requireActual('../src/lib/createDraftStore').restoreSignupDraft);
        jest.mocked(loadDraft).mockClear();
        await render();
        expect(input().props.value).toBe('Words kept before signup');
        expect(loadDraft).not.toHaveBeenCalled(); expect(mockRun).not.toHaveBeenCalled();
        expect(await pendingSignupDraft('create-owner', video.id, () => true)).not.toBeNull();
        const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
        await act(async () => generate.props.onClick(event));
        expect(mockRun).toHaveBeenCalledTimes(1);
        expect(mockRun.mock.calls[0][1].prompt).toBe('Words kept before signup');
        expect(await pendingSignupDraft('create-owner', video.id, () => true)).toBeNull();
    } finally {
        write.mockRestore(); await forgetSignupDraft(); process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous;
    }
});

test.each(['store-construction', 'restore-rejection'] as const)('signup %s failure falls back to the normal draft without breaking Create', async failure => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    const factory = failure === 'store-construction'
        ? jest.spyOn(cacheModule, 'createFileStorage').mockImplementation(() => { throw new Error('storage unavailable'); })
        : null;
    try {
        mockParams = { modelId: video.id };
        if (failure === 'store-construction') jest.mocked(restoreSignupDraft).mockImplementationOnce(jest.requireActual('../src/lib/createDraftStore').restoreSignupDraft);
        else jest.mocked(restoreSignupDraft).mockRejectedValueOnce(new Error('restore unavailable'));
        jest.mocked(loadDraft).mockClear().mockResolvedValueOnce({ v: 1, modelId: video.id, prompt: 'Normal saved words', duration: 5, aspect: null, count: 1, seed: '', negative: '' });
        await render();
        expect(loadDraft).toHaveBeenCalledWith(video.id, undefined, undefined, mockApi);
        expect(input().props.value).toBe('Normal saved words');
        expect(root.container.queryAll(n => n.children.includes(t('form.modelLoad')))).toHaveLength(0);
        const generate = root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
        expect(generate.props.accessibilityState.disabled).toBe(false);
        expect(mockRun).not.toHaveBeenCalled();
    } finally { factory?.mockRestore(); process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; }
});

test.each([true, false])('an empty form flush retires signup words only when this form displayed them (%s)', async displayed => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    const write = jest.spyOn(appCache, 'write').mockResolvedValue();
    const real = jest.requireActual('../src/lib/createDraftStore');
    try {
        await forgetSignupDraft();
        await writeSignupDraft({ kind: 'video', modelId: video.id, prompt: 'Words kept before signup' });
        await claimSignupDraft('create-owner', () => true);
        await resolveSignupRecord('create-owner', true, () => true); settleSignupDecision('create-owner');
        mockParams = { modelId: video.id };
        if (displayed) jest.mocked(restoreSignupDraft).mockImplementationOnce(real.restoreSignupDraft);
        else jest.mocked(restoreSignupDraft).mockResolvedValueOnce(null);
        jest.mocked(loadDraft).mockResolvedValueOnce(null);
        jest.mocked(saveDraft).mockClear();
        await render();
        if (displayed) await act(async () => input().props.onChangeText(''));
        await act(async () => root.unmount()); root = createRoot();
        const call = jest.mocked(saveDraft).mock.calls.at(-1)!;
        expect(call[0].prompt).toBe('');
        expect(call[5]).toBe(displayed);
        await real.saveDraft(call[0], undefined, 'create-owner', undefined, call[4], call[5]);
        const pending = await pendingSignupDraft('create-owner', video.id, () => true);
        if (displayed) expect(pending).toBeNull(); else expect(pending?.prompt).toBe('Words kept before signup');
    } finally { write.mockRestore(); await forgetSignupDraft(); process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; }
});

test.each(['text-to-image', 'text-to-video'] as const)('%s blocks payment until the inline switch is resolved', async modality => {
    const model = { ...video, modality };
    const other = { ...video, id: 'edit', name: 'Edit', modality: 'image-to-image' as const, capabilities: { ...video.capabilities, media: { image: { required: true } } } };
    jest.mocked(fetchCatalog).mockResolvedValue([model, other]);
    await render();
    const paid = () => root.container.queryAll(n => isCreateButton(n.props.accessibilityLabel))[0];
    const press = async (label: string) => {
        const button = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onClick === 'function' && (n.props.accessibilityLabel === label || JSON.stringify(n.children).includes(label)))[0];
        await act(async () => button.props.onClick(event));
    };
    expect(paid().props.accessibilityState.disabled).toBe(false);
    await press(t('attachFromDevice.attachpicturesandvideosfromPhotos'));
    expect(root.container.queryAll(n => n.children.includes(t('attachFromDevice.switchTo', { value1: other.name }))).length).toBeGreaterThan(0);
    expect(paid().props.accessibilityState.disabled).toBe(true);
    expect(mockRun).not.toHaveBeenCalled();
    await press(t('cinema.creatorWorkspace.cancel'));
    expect(paid().props.accessibilityState.disabled).toBe(false);
});
