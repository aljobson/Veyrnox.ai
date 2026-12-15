import { AI_CONSENT_TEXT, createConsentGate, ConsentDeclinedError } from '../src/lib/aiConsent';
import { act } from 'react';
import { Alert, AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import type { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { emptyTimeline, timelineOf, type Timeline } from '../src/lib/nativeEditorModel';
import { ApiError } from '../src/lib/api';
import { t } from '../src/lib/i18n';
import { resetNetworkState, markOffline } from '../src/lib/networkState';
import { OFFLINE_PAID_MESSAGE } from '../src/lib/network';
void [AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View];
const projectId = '11111111-1111-4111-8111-111111111111', jobId = '33333333-3333-4333-8333-333333333333';
const mockEnsure = jest.fn();
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: (...args: unknown[]) => mockEnsure(...args) } }));
const mockRequest = jest.fn(), mockApi = { request: mockRequest }, mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
let mockListeners: Set<() => void>;
let mockRefuse = false;
let mockSession: ReturnType<typeof useFullEditorSession>, mockOwner = 'owner';
jest.mock('../src/lib/editorFlag', () => ({
    ...jest.requireActual('../src/lib/editorFlag'),
    EDITOR_AI_EDIT_ENABLED: true,
    EDITOR_SPEECH_CUT_ENABLED: true,
}));
jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => 'on' }));
jest.mock('../src/lib/appCache', () => {
    mockListeners = new Set<() => void>();
    return { getCacheUser: () => mockOwner, subscribeCacheUser: (fn: () => void) => { mockListeners.add(fn); return () => mockListeners.delete(fn); } };
});
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn().mockResolvedValue({}), copy: jest.fn().mockResolvedValue(null), backup: jest.fn().mockResolvedValue(null) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(12) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-key-123456' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, usePreventRemove: () => () => {}, useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/chat/MakePanel', () => ({ MakePanel: () => null }));
jest.mock('../src/components/editor/useFullEditorSession', () => ({ useFullEditorSession: (args: any) => {
    mockSession = jest.requireActual('../src/components/editor/useFullEditorSession').useFullEditorSession(args);
    const mark = mockSession.markDocument;
    return { ...mockSession, markDocument: (...values: Parameters<typeof mark>) => mockRefuse ? { status: 'refused', reason: 'tooLarge' } : mark(...values) };
} }));
const seed = (): Timeline => ({ ...emptyTimeline(), seq: 1, media: { [`j-${jobId}`]: { id: `j-${jobId}`, kind: 'video', name: 'My private take', frames: 360, hasAudio: true } },
    video: [{ id: 'v1', mediaId: `j-${jobId}`, start: 0, in: 0, len: 360, trackId: 'video-0', rate: 1, volume: 1, transition: 0 }] });
const aiResult = { status: 'completed', plan: { commands: [{ op: 'split', kind: 'video', id: 'v1', frame: 60 }, { op: 'setVolume', kind: 'video', id: 'v1', volume: .5 }] }, credits: 7, summary: 'Two edits', skipped: [] };
const speechResult = { id: 'analysis', status: 'completed', analysis: { version: 1, assetId: jobId, duration: 12, provider: 'fal-scribe-v2', language: 'en', transcript: 'Hello world', chunks: [{ start: 1, end: 2, text: 'Hello' }, { start: 5, end: 7, text: 'world' }] } };
let root: Root, price: number, unavailable: boolean, resultError: ApiError | null, head: any;
const tl = () => timelineOf(mockSession.currentDocument()?.timeline);
const nodes = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const visible = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
async function press(label: string) { const matches = nodes(label); expect(matches).toHaveLength(1); await act(async () => matches[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
async function render() { await act(async () => root.render(<FullEditorScreen projectId={projectId} />)); }
async function open(mode: 'ai' | 'speech') {
    // The primary AI Edit action now opens ByeCut-style Best Cut directly. Keep the
    // lower-level AI command contract covered through the selected-clip action.
    await act(async () => mockSession.setSelection({ track: 'video', id: 'v1' }));
    const aiActions = nodes(t('editorSimple.aiEdit'));
    expect(aiActions).toHaveLength(2);
    await act(async () => aiActions.at(-1)!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    await press(t(mode === 'ai' ? 'editorAi.describe' : 'editorSpeech.silences'));
    if (mode === 'ai') await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === t('editorAi.instruction') && typeof n.props.onChangeText === 'function')[0].props.onChangeText('Split and lower volume'));
}
const sendLabel = (mode: string) => mode === 'ai' ? t('editorAi.send', { price: t('editorAi.price', { n: price }) }) : t('editorSpeech.start');
const posts = () => mockRequest.mock.calls.filter(([, init]) => init?.method === 'POST');
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetNetworkState();
    mockEnsure.mockReset().mockResolvedValue(undefined);
    mockRefuse = false; price = 7; unavailable = false; resultError = null; mockOwner = 'owner'; head = { revision: 4, document: { schema_version: 3, project_id: projectId, timeline: seed() } };
    mockRequest.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.endsWith('/quote')) { if (unavailable) throw new ApiError(501, 'unavailable'); return { credits: price, max_seconds: 60, languages: ['en'], max_commands: 20, max_instruction_chars: 500 }; }
        if (init?.method === 'POST') { if (resultError) throw resultError; return path.includes('speech-analyses') ? speechResult : aiResult; }
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.endsWith('/document')) return head;
        return { project: { id: projectId, workspace_id: 'workspace', name: 'Cut' } };
    }); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });
for (const mode of ['ai', 'speech'] as const) {
    test(`${mode}: quote price visible before Send; refreshed and changed price require reconfirmation`, async () => {
        await render(); price = 11; await open(mode);
        expect(visible(t(mode === 'ai' ? 'editorAi.price' : 'editorSpeech.price', { n: 11 }))).toBe(true); expect(posts()).toHaveLength(0);
        const all = root.container.queryAll(() => true);
        expect(all.findIndex(n => n.children.includes(t(mode === 'ai' ? 'editorAi.price' : 'editorSpeech.price', { n: 11 })))).toBeLessThan(all.findIndex(n => n.props.accessibilityLabel === sendLabel(mode)));
        resultError = new ApiError(409, 'price_changed', { credits: 13 }); await press(sendLabel(mode)); price = 13;
        expect(visible(t(mode === 'ai' ? 'editorAi.price' : 'editorSpeech.price', { n: 13 }))).toBe(true); expect(posts()).toHaveLength(1);
        resultError = null; await press(sendLabel(mode)); expect(JSON.parse(posts()[1][1].body).expectedCredits).toBe(13);
    });
    test(`${mode}: confirmed refund displays not charged and leaves timeline unchanged`, async () => {
        resultError = new ApiError(422, 'plan_unusable', { refunded: true }); await render(); const before = tl(); await open(mode); await press(sendLabel(mode));
        expect(visible(t(mode === 'ai' ? 'editorAi.notCharged' : 'editorSpeech.notCharged'))).toBe(true); expect(tl()).toEqual(before); expect(mockSession.history.canUndo).toBe(false);
    });
    test(`${mode}: Apply creates exactly one Undo; undo, redo and replacement increment revision`, async () => {
        await render(); const before = tl(), revision = mockSession.getEditRevision(); await open(mode); await press(sendLabel(mode));
        expect(tl()).toEqual(before); await press(t('editorAi.apply')); const after = tl(); expect(after).not.toEqual(before); expect(mockSession.getEditRevision()).toBe(revision + 1);
        await act(async () => mockSession.travel('undo')); expect(tl()).toEqual(before); expect(mockSession.history.canUndo).toBe(false); expect(mockSession.getEditRevision()).toBe(revision + 2);
        await act(async () => mockSession.travel('redo')); expect(tl()).toEqual(after); expect(mockSession.getEditRevision()).toBe(revision + 3);
        await act(async () => mockSession.markDocument({ ...mockSession.currentDocument()!, timeline: seed() }, false)); expect(mockSession.getEditRevision()).toBe(revision + 4);
    });
    test(`${mode}: stale Apply refuses same-looking document with a newer editRevision`, async () => {
        await render(); await open(mode); await press(sendLabel(mode)); const before = tl();
        await act(async () => mockSession.markDocument({ ...mockSession.currentDocument()!, timeline: before })); const revision = mockSession.getEditRevision();
        await press(t('editorAi.apply')); expect(tl()).toEqual(before); expect(mockSession.getEditRevision()).toBe(revision); expect(visible(t('editorAi.stale'))).toBe(true);
        if(mode==='ai') expect(visible(t('editorAi.requestCost',{n:7}))).toBe(true);
    });
    test(`${mode}: offline never starts and explains refusal`, async () => {
        await render(); await open(mode); markOffline(); await press(sendLabel(mode)); expect(posts()).toHaveLength(0); expect(visible(OFFLINE_PAID_MESSAGE)).toBe(true);
    });
}
test('501 hides both AI Edit rows', async () => {
    unavailable = true; await render();
    await act(async () => mockSession.setSelection({ track: 'video', id: 'v1' }));
    const aiActions = nodes(t('editorSimple.aiEdit'));
    expect(aiActions).toHaveLength(2);
    await act(async () => aiActions.at(-1)!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(nodes(t('editorAi.describe'))).toHaveLength(0); expect(nodes(t('editorSpeech.silences'))).toHaveLength(0); expect(nodes(t('editorSpeech.retakes'))).toHaveLength(0);
});
test.each(['f-local', 'e-device', 'p-project'])('speech unsupported source %s explains why and disables Start', async id => {
    const tl = seed(), media = Object.values(tl.media)[0]; tl.media = { [id]: { ...media, id } }; tl.video[0].mediaId = id; head.document.timeline = tl;
    await render(); await open('speech'); expect(visible(t(id.startsWith('p-') ? 'editorSpeech.unsupported' : 'editorSpeech.uploadFirst'))).toBe(true);
    expect(nodes(t('editorSpeech.start'))[0].props.accessibilityState.disabled).toBe(true); expect(posts()).toHaveLength(0);
});
test('speech preview removal checkboxes are advisory; Discard never touches history', async () => {
    await render(); const before = tl(); await open('speech'); await press(sendLabel('speech'));
    const boxes = root.container.queryAll(n => n.props.accessibilityRole === 'checkbox' && typeof n.props.onClick === 'function'); expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) await act(async () => box.props.onClick({ nativeEvent: {} }));
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(true); await press(t('editorAi.discard')); expect(tl()).toEqual(before); expect(mockSession.history.canUndo).toBe(false);
});

test('Use saved replaces the baseline and increments editRevision, clearing history', async () => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render(); await act(async () => mockSession.markDocument({ ...mockSession.currentDocument()!, brief: 'local' }));
    const revision = mockSession.getEditRevision(); head = { revision: 8, document: { ...head.document, brief: 'remote' } };
    await act(async () => mockSession.sync.useSaved());
    const confirmation = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!.find(b => b.style === 'destructive' || b.text === t('projects.restore'))!;
    await act(async () => confirmation.onPress!());
    expect(mockSession.currentDocument()?.brief).toBe('remote'); expect(mockSession.getEditRevision()).toBe(revision + 1); expect(mockSession.history.canUndo).toBe(false);
});

test('speech reports transcribing with a live region; closing cancels polling', async () => {
    await render(); await open('speech');
    mockRequest.mockImplementationOnce(async () => ({ id: 'analysis', status: 'queued' }))
        .mockImplementationOnce(async () => ({ id: 'analysis', status: 'queued', progress: 'transcribing' }));
    await press(sendLabel('speech'));
    expect(visible(t('editorSpeech.transcribing'))).toBe(true);
    expect(root.container.queryAll(n => n.props.accessibilityLiveRegion === 'polite').length).toBeGreaterThan(0);
    const poll = mockRequest.mock.calls.find(([path]) => path.includes('/speech-analyses/by-key/'))!; expect(poll[1].signal.aborted).toBe(false);
    await press(t('editorSimple.close')); expect(poll[1].signal.aborted).toBe(true);
});

for (const mode of ['ai', 'speech'] as const) test(`${mode}: refused document never announces completion`, async () => {
    await render(); await open(mode); await press(sendLabel(mode)); const before = mockSession.currentDocument();
    const selection = mockSession.selection;
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockRefuse = true;
    await press(t('editorAi.apply'));
    expect(mockSession.currentDocument()).toEqual(before);
    expect(announce).not.toHaveBeenCalledWith(t(mode === 'ai' ? 'editorAi.applied' : 'editorSpeech.applied'));
    expect(mockSession.selection).toEqual(selection);
    expect(visible(t('editorEditGate.tooLarge'))).toBe(true); expect(visible(t('editorAi.stale'))).toBe(false);
    expect(visible(t(mode === 'ai' ? 'editorAi.preview' : 'editorSpeech.preview'))).toBe(true);
    expect(nodes(sendLabel(mode))).toHaveLength(0); expect(nodes(t('recovery.retry'))).toHaveLength(0);
    await act(async () => jest.advanceTimersByTimeAsync(15000)); expect(posts()).toHaveLength(1);
    await press(t('editorAi.discard')); expect(nodes(t('editorAi.apply'))).toHaveLength(0);

});

function sheetConsent() {
    const gate = createConsentGate({ get: async () => null, set: async () => undefined, remove: async () => undefined });
    gate.setUser('owner');
    let outcome: unknown;
    mockEnsure.mockImplementation((path, method, prompt) => {
        const pending = gate.ensure(path, method, prompt);
        void pending.then(() => { outcome = 'agreed'; }, error => { outcome = error; });
        return pending;
    });
    return () => outcome;
}
test('speech asks inside its sheet before queueing or creating a key; Agree sends once', async () => {
    sheetConsent();
    const uuid = jest.spyOn(require('expo-crypto'), 'randomUUID');
    await render(); await open('speech'); uuid.mockClear();
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await press(t('editorSpeech.start'));
    expect(visible(AI_CONSENT_TEXT.title)).toBe(true);
    expect(posts()).toHaveLength(0); expect(uuid).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalledWith(t('editorSpeech.queued'));
    expect(nodes(AI_CONSENT_TEXT.agree)).toHaveLength(1);
    expect(nodes(AI_CONSENT_TEXT.privacyLabel)).toHaveLength(1);
    await press(AI_CONSENT_TEXT.agree);
    expect(posts()).toHaveLength(1);
    expect(mockEnsure).toHaveBeenCalledWith('/api/v1/editor/speech-analyses', 'POST', expect.any(Function));
});
test('speech Cancel declines without a POST and explains consent', async () => {
    const outcome = sheetConsent();
    await render(); await open('speech'); await press(t('editorSpeech.start'));
    await press(AI_CONSENT_TEXT.decline);
    expect(outcome()).toBeInstanceOf(ConsentDeclinedError);
    expect(posts()).toHaveLength(0); expect(visible(t('editorAi.consent'))).toBe(true);
});
test('unmounting the open speech consent resolves it as declined', async () => {
    const outcome = sheetConsent();
    await render(); await open('speech'); await press(t('editorSpeech.start'));
    expect(visible(AI_CONSENT_TEXT.title)).toBe(true);
    await act(async () => root.unmount()); root = createRoot();
    expect(outcome()).toBeInstanceOf(ConsentDeclinedError);
    expect(posts()).toHaveLength(0);
});

jest.mock('../src/lib/editorTitleMetrics',()=>({
    canMeasureTitle:()=>true,
    measureTitle:(text:string)=>({scale:text === 'W'.repeat(150) ? .7 : 1,left:-.3,right:.3,top:-.04,bottom:.04}),
}));

test.each([false,true])('AI title diagram or width refusal leaves the original intact, wide = %s',async wide=>{
    await render();
    const before=tl();
    await open('ai');
    const text=wide?'W'.repeat(150):'Welcome to my channel';
    mockRequest.mockResolvedValueOnce({...aiResult,plan:{commands:[{op:'addText',text,start:0,len:30}]}});
    await press(sendLabel('ai'));
    if (wide) {
        expect(nodes(t('editorAi.apply'))).toHaveLength(0);
        expect(visible(t('editorAi.titleWidth',{title:text})+' '+t('editorAi.requestCost',{n:7}))).toBe(true);
        expect(nodes(t('editorAi.repeat',{price:t('editorAi.price',{n:7})}))).toHaveLength(0);
    } else {
        expect(visible(t('editorAi.titlePosition',{title:text,frame:0,percent:85}))).toBe(true);
        expect(root.container.queryAll(n=>n.props.accessibilityElementsHidden && n.props.importantForAccessibility==='no-hide-descendants'
            && typeof n.props.onLayout==='function').length).toBeGreaterThan(0);
        await press(t('editorAi.discard'));
    }
    expect(posts()).toHaveLength(1);
    expect(tl()).toEqual(before);
});

test.each(['hidden','locked'])('warn before sending a title with a %s lane but allow other edits',async reason=>{
    head.document.timeline.tracks.find((track: {kind:string})=>track.kind==='text')[reason]=true;
    await render();
    await open('ai');
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    expect(visible(t('editorAi.titleTrack'))).toBe(true);
    await act(async()=>input.props.onChangeText('Add a title'));
    expect(visible(t('editorAi.titleTrack'))).toBe(true);
    expect(nodes(sendLabel('ai'))).toHaveLength(0);
    expect(posts()).toHaveLength(0);
    await act(async()=>input.props.onChangeText('Split and lower volume'));
    expect(nodes(sendLabel('ai'))).toHaveLength(0);
    await press(t('editorAi.clipVolume',{n:50}));
    expect(root.container.queryAll(n=>n.children.some(c=>typeof c==='string' && c.includes('50%') && c.includes('#1'))).length).toBeGreaterThan(0);
    expect(root.container.queryAll(n=>n.children.some(c=>typeof c==='string' && c.includes('1 step ·'))).length).toBeGreaterThan(0);
    await press(t('editorAi.discard'));
    const draft=()=>root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0].props.value;
    expect(draft()).toBe('Split and lower volume');
    await press(t('editorAi.clipVolume',{n:0}));
    await press(t('editorAi.apply'));
    expect(tl().video[0].volume).toBe(0);
    expect(draft()).toBe('Split and lower volume');
    expect(posts()).toHaveLength(0);
});

test('missing native metrics block title and mixed requests across languages before payment',async()=>{
    const metrics=jest.spyOn(require('../src/lib/editorTitleMetrics'),'canMeasureTitle').mockReturnValue(false);
    await render(); await open('ai');
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    expect(visible(t('editorAi.titleCheck'))).toBe(true);
    for(const text of ['Add a new title "Welcome"','Add a title: Hello, world!', 'Add a title then fade in','Ajouter un titre “Bienvenue”','Añade un título «Hola»','Füge einen Titel hinzu','Adicione um título','Добавь заголовок','أضف عنوانًا','शीर्षक जोड़ें','添加标题','タイトルを追加','제목 추가']){
        await act(async()=>input.props.onChangeText(text));
        expect(visible(t('editorAi.titleCheck'))).toBe(true);
        expect(nodes(t('editorAi.clipVolume',{n:50}))).toHaveLength(1);
        expect(nodes(sendLabel('ai'))).toHaveLength(0);
    }
    expect(posts()).toHaveLength(0);
    metrics.mockRestore();
});

test('typing reuses the project snapshot and a changed canvas alone prevents Apply',async()=>{
    const {EditorAiEditSheet}=require('../src/components/editor/EditorAiEditSheet');
    const apply=jest.fn();
    let aspect='9:16';
    const landscape=timelineOf(seed());
    landscape.aspect='source';
    Object.assign(Object.values(landscape.media)[0],{width:1920,height:1080});
    const snapshot=jest.fn(()=>({timeline:landscape,canvas:{aspect_ratio:aspect,frame_rate:30},
        freshness:{projectId,accountId:mockOwner,editRevision:1}}));
    await act(async()=>root.render(<EditorAiEditSheet api={mockApi} quote={{credits:7}} snapshot={snapshot}
        apply={apply} onClose={jest.fn()} onUnavailable={jest.fn()}/>));
    const count=snapshot.mock.calls.length;
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    for(const value of ['A','Add','Add a title']) await act(async()=>input.props.onChangeText(value));
    expect(snapshot.mock.calls).toHaveLength(count);
    mockRequest.mockResolvedValueOnce({...aiResult,plan:{commands:[{op:'addText',text:'Intro',start:0,len:30}]}});
    await press(sendLabel('ai'));
    expect(visible(t('editorAi.titlePosition',{title:'Intro',frame:0,percent:85}))).toBe(true);
    const diagram=root.container.queryAll(n=>n.props.importantForAccessibility==='no-hide-descendants' && typeof n.props.onLayout==='function');
    expect(diagram.map(n=>StyleSheet.flatten(n.props.style)?.aspectRatio)).toContain(9/16);
    await act(async()=>diagram[0].props.onLayout({nativeEvent:{layout:{width:135,height:240}}}));
    const introRow=root.container.queryAll(n=>n.children.includes('Intro') && typeof n.props.onLayout==='function')[0];
    await act(async()=>introRow.props.onLayout({nativeEvent:{layout:{width:120}}}));
    aspect='16:9';
    await press(t('editorAi.apply'));
    expect(apply).not.toHaveBeenCalled();
    expect(visible(t('editorAi.stale'))).toBe(true);
    expect(visible(t('editorAi.requestCost',{n:7}))).toBe(true);
    expect(posts()).toHaveLength(1);
});

test('completed refusal requires different words even after whitespace edits',async()=>{
    await render(); await open('ai');
    mockRequest.mockResolvedValueOnce({...aiResult,plan:{commands:[{op:'addText',text:'W'.repeat(150),start:0,len:30}]}});
    await press(sendLabel('ai'));
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    await act(async()=>input.props.onChangeText(' Split   and lower volume '));
    expect(nodes(sendLabel('ai'))[0].props.accessibilityState.disabled).toBe(true);
    expect(visible(t('editorAi.changeWords'))).toBe(true);
    await act(async()=>input.props.onChangeText('Trim the clip'));
    expect(visible(t('editorAi.changeWords'))).toBe(false);
    expect(nodes(sendLabel('ai'))[0].props.accessibilityState.disabled).toBe(false);
    expect(posts()).toHaveLength(1);
});

test('missing status and lost capability permit exit and same-key recovery',async()=>{
    const metrics=jest.spyOn(require('../src/lib/editorTitleMetrics'),'canMeasureTitle').mockReturnValue(true);
    await render(); await open('ai');
    mockRequest.mockRejectedValueOnce(new Error('lost')).mockRejectedValueOnce(new ApiError(404,'request_not_found'));
    await press(sendLabel('ai'));
    const key=JSON.parse(posts()[0][1].body).idempotencyKey;
    metrics.mockReturnValue(false);
    mockRequest.mockRejectedValueOnce(new ApiError(404,'request_not_found'));
    await press(t('editorAi.checkStatus'));
    await press(t('editorSimple.close'));
    expect(nodes(t('editorAi.checkStatus'))).toHaveLength(0);
    expect(visible(t('editorAi.pendingReturn',{action:t('editorAi.describe')}))).toBe(true);
    await act(async()=>jest.advanceTimersByTime(65000));
    await open('ai');
    expect(nodes(t('editorAi.checkStatus'))).toHaveLength(1);
    mockRequest.mockResolvedValueOnce(aiResult);
    await press(t('editorAi.checkStatus'));
    expect(mockRequest.mock.calls.filter(([path])=>path.endsWith('/by-key/'+key))).toHaveLength(3);
    expect(posts()).toHaveLength(1);
    expect(nodes(t('editorAi.apply'))).toHaveLength(1);
    expect(visible(t('editorAi.pending'))).toBe(false);
    expect(visible(t('editorAi.notCharged'))).toBe(false);
});

test('unknown wording cannot send after capability changes, pending retries keep their key',async()=>{
    const metrics=jest.spyOn(require('../src/lib/editorTitleMetrics'),'canMeasureTitle').mockReturnValue(true);
    await render(); await open('ai');
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    await act(async()=>input.props.onChangeText('Put my name above the trees and fade out'));
    metrics.mockReturnValue(false);
    await press(sendLabel('ai'));
    expect(posts()).toHaveLength(0);
    metrics.mockReturnValue(true);
    await act(async()=>input.props.onChangeText('Lower the volume'));
    mockRequest.mockResolvedValueOnce({status:'pending'});
    await press(sendLabel('ai'));
    expect(posts()).toHaveLength(1);
    const retry=t('editorAi.repeat',{price:t('editorAi.price',{n:7})});
    metrics.mockReturnValue(false);
    await press(retry);
    expect(posts()).toHaveLength(1);
    expect(nodes(t('editorAi.checkStatus'))).toHaveLength(1);
    metrics.mockReturnValue(true);
    mockRequest.mockResolvedValueOnce({status:'pending'});
    await press(t('editorAi.checkStatus'));
    await press(retry);
    expect(posts()).toHaveLength(2);
    expect(posts()[1][1].body).toEqual(posts()[0][1].body);
});

test('local choices cannot modify a locked video or forward an indirect draft', async()=>{
    head.document.timeline.tracks.forEach((track: {locked:boolean})=>{track.locked=true;});
    await render(); await open('ai');
    const input=root.container.queryAll(n=>n.props.accessibilityLabel===t('editorAi.instruction') && typeof n.props.onChangeText==='function')[0];
    await act(async()=>input.props.onChangeText('Put my name above the trees and fade out'));
    expect(visible(t('editorAi.selectClip'))).toBe(true);
    expect(nodes(t('editorAi.clipVolume',{n:50}))).toHaveLength(0);
    expect(nodes(sendLabel('ai'))).toHaveLength(0);
    expect(posts()).toHaveLength(0);
    expect(tl().video[0].volume).toBe(1);
});

test('Close revokes queued retry and status actions even after return',async()=>{
    await render(); await open('ai');
    mockRequest.mockResolvedValueOnce({status:'pending'});
    await press(sendLabel('ai'));
    const event={nativeEvent:{},currentTarget:1,target:1};
    const retry=nodes(t('editorAi.repeat',{price:t('editorAi.price',{n:7})}))[0].props.onClick;
    const check=nodes(t('editorAi.checkStatus'))[0].props.onClick;
    const close=nodes(t('editorSimple.close'))[0].props.onClick;
    await act(async()=>{close(event);retry(event);check(event);});
    expect(posts()).toHaveLength(1);
    await open('ai');
    await act(async()=>{check(event);retry(event);});
    expect(mockRequest.mock.calls.filter(([path])=>path.includes('/by-key/'))).toHaveLength(0);
    expect(posts()).toHaveLength(1);
});

test('TitlePositions holds deferred diagram until measured, exposes unavailable state on failure, and shares custom font readiness', async () => {
    const { EditorAiEditSheet, TitlePositions } = require('../src/components/editor/EditorAiEditSheet');
    const tlWithCaption = timelineOf(seed());
    const textTrackId = tlWithCaption.tracks.find(track => track.kind === 'text')!.id;
    tlWithCaption.text = [{ id: 't1', trackId: textTrackId, start: 0, len: 30, text: 'Existing caption', x: .5, y: .85, size: 6 }];
    const snapshot = () => ({ timeline: tlWithCaption, canvas: { aspect_ratio: '9:16', frame_rate: 30 }, freshness: { projectId, accountId: mockOwner, editRevision: 1 } });
    await act(async () => root.render(<EditorAiEditSheet api={mockApi} quote={{ credits: 7 }} snapshot={snapshot}
        fontReady={() => true} apply={jest.fn()} onClose={jest.fn()} onUnavailable={jest.fn()} />));
    const input = root.container.queryAll(n => n.props.accessibilityLabel === t('editorAi.instruction') && typeof n.props.onChangeText === 'function')[0];
    await act(async () => input.props.onChangeText('Add intro title'));
    mockRequest.mockResolvedValueOnce({ ...aiResult, plan: { commands: [{ op: 'addText', text: 'Intro', start: 0, len: 30 }] } });
    await press(sendLabel('ai'));
    const diagram = root.container.queryAll(n => n.props.importantForAccessibility === 'no-hide-descendants' && typeof n.props.onLayout === 'function')[0];
    await act(async () => diagram.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    const rows = () => root.container.queryAll(n => n.props.numberOfLines === 1 && typeof n.props.onLayout === 'function');
    expect(rows()).toHaveLength(2);
    // Before measurement, diagram text rows are hidden while the accessible position description remains visible.
    expect(visible(t('editorAi.titlePosition', { title: 'Intro', frame: 0, percent: 20 }))).toBe(true);
    for (const row of rows()) expect(StyleSheet.flatten(row.props.style).opacity).toBe(0);
    await act(async () => rows().forEach((row, i) => row.props.onLayout({ nativeEvent: { layout: { width: i ? 120 : 280 } } })));
    for (const row of rows()) expect(StyleSheet.flatten(row.props.style).opacity).not.toBe(0);
    // On rotation with no layout callback, explicit unavailable state appears after timeout while title text stays readable.
    await act(async () => diagram.props.onLayout({ nativeEvent: { layout: { width: 288, height: 162 } } }));
    await act(async () => jest.advanceTimersByTimeAsync(1500));
    expect(visible(t('editor.previewunavailable'))).toBe(true);
    expect(visible(t('editorAi.titlePosition', { title: 'Intro', frame: 0, percent: 20 }))).toBe(true);
    // Delayed custom font readiness propagates into TitlePositions and remeasures with the loaded custom family.
    const family = 'VXFont_' + 'b'.repeat(64);
    const customTl = timelineOf(seed());
    customTl.text = [
        { id: 't1', trackId: textTrackId, start: 0, len: 30, text: 'Brand caption', x: .5, y: .85, size: 6, caption: true, style: { font: family } },
        { id: 't2', trackId: textTrackId, start: 0, len: 30, text: 'Intro', x: .5, y: .2, size: 6 },
    ];
    const plan = { ok: true, canvasAspect: '9:16' as const, next: customTl, steps: [], skipped: [], before: { clips: 2, end: 360 },
        placements: [{ id: 't2', title: 'Intro', frame: 0, percent: 20 }] };
    await act(async () => root.render(<TitlePositions plan={plan} fontReady={() => false} />));
    const customDiagram = root.container.queryAll(n => n.props.importantForAccessibility === 'no-hide-descendants' && typeof n.props.onLayout === 'function')[0];
    await act(async () => customDiagram.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    const brandRow = () => rows().find(n => n.children.includes('Brand caption'))!;
    expect(StyleSheet.flatten(brandRow().props.style).fontFamily).toBeUndefined();
    await act(async () => rows().forEach(row => row.props.onLayout({ nativeEvent: { layout: { width: 200 } } })));
    expect(StyleSheet.flatten(brandRow().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 200);
    await act(async () => root.render(<TitlePositions plan={plan} fontReady={(f: string) => f === family} />));
    expect(StyleSheet.flatten(brandRow().props.style).fontFamily).toBe(family);
    expect(StyleSheet.flatten(brandRow().props.style).opacity).toBe(0);
    await act(async () => brandRow().props.onLayout({ nativeEvent: { layout: { width: 320 } } }));
    expect(StyleSheet.flatten(brandRow().props.style).opacity).not.toBe(0);
    expect(StyleSheet.flatten(brandRow().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 320);
});

test('occupied space refusal omits misleading timing advice (K1) alongside wording lock', async () => {
    await render();
    await open('ai');
    const cmd = { op: 'addText', text: 'Intro', start: 0, len: 30 };
    mockRequest.mockResolvedValueOnce({ ...aiResult, plan: { commands: [cmd, cmd, cmd, cmd] } });
    await press(sendLabel('ai'));
    const refusal = t('editorAi.noTitleSpace', { title: 'Intro' });
    expect(refusal).not.toContain('timing');
    expect(visible(refusal + ' ' + t('editorAi.requestCost', { n: 7 }))).toBe(true);
    expect(visible(t('editorAi.changeWords'))).toBe(true);
    expect(nodes(sendLabel('ai'))[0].props.accessibilityState.disabled).toBe(true);
});

test('FullEditorScreen holds playback on a cold deferred one-frame cue until measured and never skips it', async () => {
    const tlCue = timelineOf(seed());
    const textTrackId = tlCue.tracks.find(track => track.kind === 'text')!.id;
    const wide = 'W'.repeat(40);
    tlCue.text = [{ id: 'c1', trackId: textTrackId, start: 6, len: 1, text: wide, x: .5, y: .85, size: 6 }];
    head.document.timeline = tlCue;
    await render();
    const previewHost = root.container.queryAll(n => typeof n.props.onLayout === 'function').find(n => {
        const s = StyleSheet.flatten(n.props.style);
        return s?.position === 'absolute' && s?.top === 0 && s?.left === 0 && s?.right === 0 && s?.bottom === 0;
    })!;
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    // Direct cold seek straight to frame 6 (bypassing lookahead warm-up) and start playing.
    await act(async () => { mockSession.setFrame(6); mockSession.setPlaying(true); });
    const row = () => root.container.queryAll(n => n.children.includes(wide) && typeof n.props.onLayout === 'function')[0];
    expect(StyleSheet.flatten(row().props.style).opacity).toBe(0);
    // Playback ticks while layout is deferred must hold frame 6 instead of skipping the one-frame cue.
    await act(async () => jest.advanceTimersByTimeAsync(100));
    expect(mockSession.frameStore.get()).toBe(6);
    await act(async () => row().props.onLayout({ nativeEvent: { layout: { width: 360 } } }));
    expect(StyleSheet.flatten(row().props.style).opacity).not.toBe(0);
    expect(StyleSheet.flatten(row().props.style).transform[0].scaleX).toBeCloseTo(135 * .92 / 360);
    // Once measured and visible, the next frame tick advances past frame 6.
    await act(async () => jest.advanceTimersByTimeAsync(40));
    expect(mockSession.frameStore.get()).toBeGreaterThan(6);
});

test('FullEditorScreen gives newly measured frame a fresh full 33 ms dwell after 131 ms release (two rows, pause, replacement, final frame)', async () => {
    const tlCue = timelineOf(seed());
    const textTrackId = tlCue.tracks.find(track => track.kind === 'text')!.id;
    tlCue.text = [
        { id: 'c1', trackId: textTrackId, start: 6, len: 1, text: 'FirstRow\nSecondRow', x: .5, y: .85, size: 6 },
        { id: 'c2', trackId: textTrackId, start: 359, len: 1, text: 'FinalCue', x: .5, y: .85, size: 6 },
    ];
    head.document.timeline = tlCue;
    await render();
    const previewHost = root.container.queryAll(n => typeof n.props.onLayout === 'function').find(n => {
        const s = StyleSheet.flatten(n.props.style);
        return s?.position === 'absolute' && s?.top === 0 && s?.left === 0 && s?.right === 0 && s?.bottom === 0;
    })!;
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    // 1. Two rows settling separately: row 1 at 80 ms, row 2 at 131 ms (1 ms before 132 ms 4th 33 ms tick).
    await act(async () => { mockSession.setFrame(6); mockSession.setPlaying(true); });
    await act(async () => jest.advanceTimersByTimeAsync(80));
    const rows = () => root.container.queryAll(n => n.props.numberOfLines === 1 && typeof n.props.onLayout === 'function');
    expect(rows()).toHaveLength(2);
    await act(async () => rows()[0].props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
    // Row 2 is still unmeasured: frame 6 must remain held through 131 ms.
    await act(async () => jest.advanceTimersByTimeAsync(51));
    expect(mockSession.frameStore.get()).toBe(6);
    // Final row settles at t = 131 ms: must dwell full 33 ms (stay on frame 6 through 163 ms, advance once to 7 at 164 ms).
    await act(async () => rows()[1].props.onLayout({ nativeEvent: { layout: { width: 240 } } }));
    await act(async () => jest.advanceTimersByTimeAsync(1)); // 132 ms (old tick phase)
    expect(mockSession.frameStore.get()).toBe(6);
    await act(async () => jest.advanceTimersByTimeAsync(31)); // 163 ms
    expect(mockSession.frameStore.get()).toBe(6);
    await act(async () => jest.advanceTimersByTimeAsync(1)); // 164 ms
    expect(mockSession.frameStore.get()).toBe(7);
    // 2. Manual Pause during hold: settling after pause must NOT advance frame.
    await act(async () => { mockSession.setPlaying(false); mockSession.setFrame(359); mockSession.setPlaying(true); });
    await act(async () => jest.advanceTimersByTimeAsync(90));
    await act(async () => mockSession.setPlaying(false));
    const finalRow = () => root.container.queryAll(n => n.children.includes('FinalCue') && typeof n.props.onLayout === 'function')[0];
    await act(async () => finalRow().props.onLayout({ nativeEvent: { layout: { width: 220 } } }));
    await act(async () => jest.advanceTimersByTimeAsync(100));
    expect(mockSession.frameStore.get()).toBe(359);
    expect(mockSession.playing).toBe(false);
    // 3. Final frame (359) cold cue after rotation: dwells full 33 ms after release at 131 ms before resetting to 0 at 164 ms.
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 288, height: 162 } } }));
    await act(async () => mockSession.setPlaying(true));
    await act(async () => jest.advanceTimersByTimeAsync(131));
    expect(mockSession.frameStore.get()).toBe(359);
    expect(mockSession.playing).toBe(true);
    await act(async () => finalRow().props.onLayout({ nativeEvent: { layout: { width: 260 } } }));
    await act(async () => jest.advanceTimersByTimeAsync(32)); // 163 ms
    expect(mockSession.frameStore.get()).toBe(359);
    expect(mockSession.playing).toBe(true);
    await act(async () => jest.advanceTimersByTimeAsync(1)); // 164 ms
    expect(mockSession.frameStore.get()).toBe(0);
    expect(mockSession.playing).toBe(false);
});

test('FullEditorScreen timeout stays paused on affected frame with persistent accessible failure, single announcement, and durable Retry (UAT-P15-01)', async () => {
    const tlCue = timelineOf(seed());
    const textTrackId = tlCue.tracks.find(track => track.kind === 'text')!.id;
    tlCue.text = [{ id: 'c1', trackId: textTrackId, start: 6, len: 1, text: 'NeverMeasures', x: .5, y: .85, size: 6 }];
    head.document.timeline = tlCue;
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await render();
    const previewHost = root.container.queryAll(n => typeof n.props.onLayout === 'function').find(n => {
        const s = StyleSheet.flatten(n.props.style);
        return s?.position === 'absolute' && s?.top === 0 && s?.left === 0 && s?.right === 0 && s?.bottom === 0;
    })!;
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    await act(async () => { mockSession.setFrame(6); mockSession.setPlaying(true); });
    announce.mockClear();
    await act(async () => jest.advanceTimersByTimeAsync(1500));
    // Must stay PAUSED on frame 6 (never advance past unseen cue or flash away after 33 ms).
    expect(mockSession.playing).toBe(false);
    expect(mockSession.frameStore.get()).toBe(6);
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(mockSession.playing).toBe(false);
    expect(mockSession.frameStore.get()).toBe(6);
    expect(visible(t('editor.previewunavailable'))).toBe(true);
    const unavailableAnnouncements = announce.mock.calls.filter(([msg]) => msg === t('editor.previewunavailable'));
    expect(unavailableAnnouncements).toHaveLength(1);
    // Durable Retry recovers cleanly when layout arrives.
    await press(t('editor.retryNow'));
    const row = root.container.queryAll(n => n.children.includes('NeverMeasures') && typeof n.props.onLayout === 'function')[0];
    await act(async () => row.props.onLayout({ nativeEvent: { layout: { width: 260 } } }));
    expect(visible(t('editor.previewunavailable'))).toBe(false);
    expect(StyleSheet.flatten(row.props.style).opacity).not.toBe(0);
});

test('overlapping inline and fullscreen holds stay independent across hidden completion, replacement, and modal close (QA-15-02 / UAT-P15-02)', async () => {
    const { PlaybackPreview } = require('../src/components/editor/EditorPlayback');
    const tlCue = timelineOf(seed());
    const textTrackId = tlCue.tracks.find(track => track.kind === 'text')!.id;
    tlCue.text = [
        { id: 'c1', trackId: textTrackId, start: 6, len: 1, text: 'OverlapCue', x: .5, y: .85, size: 6 },
        { id: 'c2', trackId: textTrackId, start: 20, len: 1, text: 'ReplacedCue', x: .5, y: .85, size: 6 },
    ];
    head.document.timeline = tlCue;
    await render();
    const previewHost = root.container.queryAll(n => typeof n.props.onLayout === 'function').find(n => {
        const s = StyleSheet.flatten(n.props.style);
        return s?.position === 'absolute' && s?.top === 0 && s?.left === 0 && s?.right === 0 && s?.bottom === 0;
    })!;
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    await act(async () => { mockSession.setFrame(6); mockSession.setPlaying(true); });
    // Mount a second active PlaybackPreview representing fullscreen sharing the same session clock.
    const modalRoot = createRoot();
    const fullscreenPending = (p: boolean) => (mockSession.setTextPending as (pending: boolean, source?: string) => void)(p, 'fullscreen');
    try {
        await act(async () => modalRoot.render(<PlaybackPreview frameStore={mockSession.frameStore} timeline={tlCue}
            api={mockApi} playing localMediaUris={{}} surfaceActive onTextPending={fullscreenPending}
            onTextTimeout={(mockSession as any).pauseForTextTimeout} />));
        const modalHost = modalRoot.container.queryAll(n => typeof n.props.onLayout === 'function')[0];
        await act(async () => modalHost.props.onLayout({ nativeEvent: { layout: { width: 390, height: 693 } } }));
        // Hidden inline finishes measuring first: fullscreen hold must keep frame 6 paused.
        const inlineRow = root.container.queryAll(n => n.children.includes('OverlapCue') && typeof n.props.onLayout === 'function')[0];
        await act(async () => inlineRow.props.onLayout({ nativeEvent: { layout: { width: 260 } } }));
        await act(async () => jest.advanceTimersByTimeAsync(100));
        expect(mockSession.frameStore.get()).toBe(6);
        // Fullscreen finishes measuring: frame 6 gets a fresh 33 ms dwell before advancing.
        const modalRow = modalRoot.container.queryAll(n => n.children.includes('OverlapCue') && typeof n.props.onLayout === 'function')[0];
        await act(async () => modalRow.props.onLayout({ nativeEvent: { layout: { width: 400 } } }));
        await act(async () => jest.advanceTimersByTimeAsync(32));
        expect(mockSession.frameStore.get()).toBe(6);
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(mockSession.frameStore.get()).toBe(7);
        // Seek/replacement to cold frame 20 while both surfaces are mounted, then close (unmount) modal:
        // modal cleanup must release ONLY 'fullscreen', keeping inline's hold on frame 20 intact!
        await act(async () => mockSession.setFrame(20));
        await act(async () => modalRoot.unmount());
        await act(async () => jest.advanceTimersByTimeAsync(100));
        expect(mockSession.frameStore.get()).toBe(20);
        // Inline resolves frame 20 -> fresh 33 ms dwell -> advances to 21.
        const replacedRow = root.container.queryAll(n => n.children.includes('ReplacedCue') && typeof n.props.onLayout === 'function')[0];
        await act(async () => replacedRow.props.onLayout({ nativeEvent: { layout: { width: 260 } } }));
        await act(async () => jest.advanceTimersByTimeAsync(32));
        expect(mockSession.frameStore.get()).toBe(20);
        await act(async () => jest.advanceTimersByTimeAsync(1));
        expect(mockSession.frameStore.get()).toBe(21);
    } finally {
        try { await act(async () => modalRoot.unmount()); } catch {}
    }
});

test('TitlePositionDiagram shows waiting state, blocks silent Apply during blank wait, hides invisible descendants on both platforms, announces once, and offers durable Retry + Undo (UAT-P15-03 / UAT-P15-04)', async () => {
    const tlWithCaption = timelineOf(seed());
    const textTrackId = tlWithCaption.tracks.find(track => track.kind === 'text')!.id;
    tlWithCaption.text = [{ id: 't1', trackId: textTrackId, start: 0, len: 30, text: 'Existing caption', x: .5, y: .85, size: 6 }];
    head.document.timeline = tlWithCaption;
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await render();
    const previewHost = root.container.queryAll(n => typeof n.props.onLayout === 'function').find(n => {
        const s = StyleSheet.flatten(n.props.style);
        return s?.position === 'absolute' && s?.top === 0 && s?.left === 0 && s?.right === 0 && s?.bottom === 0;
    })!;
    await act(async () => previewHost.props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    const bgRow = root.container.queryAll(n => n.children.includes('Existing caption') && typeof n.props.onLayout === 'function')[0];
    await act(async () => bgRow.props.onLayout({ nativeEvent: { layout: { width: 180 } } }));
    const before = tl();
    await open('ai');
    mockRequest.mockResolvedValueOnce({ ...aiResult, plan: { commands: [{ op: 'addText', text: 'Intro', start: 0, len: 30 }] } });
    announce.mockClear();
    await press(sendLabel('ai'));
    // During blank wait (before layout): waiting feedback visible, Apply disabled (no silent Apply during blank wait), Discard enabled.
    expect(visible(t('editor.loadingmediapreview'))).toBe(true);
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(true);
    expect(nodes(t('editorAi.discard'))[0].props.accessibilityState.disabled).toBe(false);
    // Diagram artwork stays hidden from accessibility on both platforms in every state.
    const diagram = () => root.container.queryAll(n => n.props.accessibilityElementsHidden === true
        && n.props.importantForAccessibility === 'no-hide-descendants' && typeof n.props.onLayout === 'function'
        && StyleSheet.flatten(n.props.style)?.overflow === 'hidden')[0];
    expect(diagram()).toBeDefined();
    await act(async () => diagram().props.onLayout({ nativeEvent: { layout: { width: 135, height: 240 } } }));
    // Still waiting for FittedLine onLayout: Apply still disabled.
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(true);
    // Timeout at 1500 ms: artwork stays hidden from accessibility on both platforms, single high-contrast status on sheet surface, durable Retry, Apply enabled for independent validated plan.
    announce.mockClear();
    await act(async () => jest.advanceTimersByTimeAsync(1500));
    expect(diagram()).toBeDefined();
    expect(diagram().props.accessibilityElementsHidden).toBe(true);
    expect(diagram().props.importantForAccessibility).toBe('no-hide-descendants');
    expect(visible(t('editor.previewunavailable'))).toBe(true);
    const unavailableText = root.container.queryAll(n => n.children.includes(t('editor.previewunavailable')))[0];
    expect(StyleSheet.flatten(unavailableText.props.style).color).toBe('#f2f2f3');
    expect(announce.mock.calls.filter(([msg]) => msg === t('editor.previewunavailable'))).toHaveLength(1);
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(false);
    // Tap durable Retry: returns to waiting (disables Apply again) until rows measure.
    await press(t('editor.retryNow'));
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(true);
    const rows = root.container.queryAll(n => n.props.numberOfLines === 1 && typeof n.props.onLayout === 'function');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    await act(async () => rows.forEach(row => row.props.onLayout({ nativeEvent: { layout: { width: 200 } } })));
    expect(visible(t('editor.previewunavailable'))).toBe(false);
    expect(nodes(t('editorAi.apply'))[0].props.accessibilityState.disabled).toBe(false);
    // Post-Apply one-step Undo and Redo restore exact timeline.
    await press(t('editorAi.apply'));
    expect(tl().text.some(item => item.text === 'Intro')).toBe(true);
    await act(async () => mockSession.travel('undo'));
    expect(tl()).toEqual(before);
    await act(async () => mockSession.travel('redo'));
    expect(tl().text.some(item => item.text === 'Intro')).toBe(true);
});
