import { acceptedReferences } from '../src/lib/createHandoff';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { plural, t, setLocaleFromDevice } from '../src/lib/i18n';
import { activeTemplate, templateParams } from '../src/lib/templateHandoff';
import { SourceTiles } from '../src/components/create/AttachSheet';
import { SourcePicker, rememberUploadPreview } from '../src/components/SourcePicker';
import { UploadLimitNote } from '../src/components/create/AttachMore';
import { parseSwapPreview } from '../src/lib/templateSwap/preview';
import { SongCover } from '../src/components/library/MediaTape';
import { LibraryMedia } from '../src/components/library/LibraryMedia';
import { LibraryVideoPreview } from '../src/components/library/LibraryVideoPreview';
import { clearPosters, posterCandidateTimes, posterFor } from '../src/lib/videoPoster';
import { modelChoices } from '../src/lib/createOptions';
import { previewJobIdForVideo } from '../src/components/music/video/VideoList';
import { activeDialogueModel, buildDialogueFallbackRequest } from '../src/lib/speech/dialogue';
import { MusicPlayer } from '../src/components/music/MusicPlayer';
import { MusicAddTrackTray } from '../src/components/beats/MusicAddTrackSheet';
import { CreateTypeTabs } from '../src/components/create/CreateTypeTabs';
import { headerCreditsOptions, HeaderCredits } from '../src/components/HeaderChips';
import { bestCutVideoMime } from '../src/components/editor/BestCutSheet';
import { BestCutProgressCard } from '../src/components/editor/BestCutProgressCard';
import { ChatComposerDeck } from '../src/components/chat/ChatComposerDeck';
import { bestCutProgressFraction, speechUploadContentType } from '../src/lib/bestCutFlow';
import { bestCutProjectClips } from '../src/lib/bestCutProjectClips';
import { bestCutBefore } from '../src/lib/applyBestCut';
import { validateAgentTimeline } from '../src/lib/editorAgentOperations';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { studioColors } from '../src/theme';
import { ApiError, type ApiClient } from '../src/lib/api';
import type { CatalogModel } from '../src/lib/media';

let mockPlayerState = { state: 'playing' as const, position: 1, duration: 0, retryAt: undefined };
let mockBalance: number | null = 4326;
const mockVideoPlayer = { muted: false, loop: false, audioMixingMode: '', currentTime: 0, play: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) };
const mockPlaybackPreviewProps = jest.fn();

jest.mock('../src/lib/crash', () => ({ reportError: jest.fn(), reportMessage: jest.fn() }));
jest.mock('../src/auth/AuthProvider', () => ({
    useAuth: () => ({ api: { request: jest.fn(), getBalance: jest.fn() }, user: { id: 'user-a' } }),
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), VideoExportPreset: { Passthrough: 0 } }));
jest.mock('expo-notifications', () => ({ requestPermissionsAsync: jest.fn(), scheduleNotificationAsync: jest.fn() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('expo-video', () => ({
    useVideoPlayer: () => mockVideoPlayer,
    VideoView: (props: object) => {
        const { View } = require('react-native');
        return <View testID="mock-video-view" {...props} />;
    },
}));
jest.mock('../src/components/editor/EditorPlayback', () => ({
    PlaybackPreview: (props: Record<string, unknown>) => {
        mockPlaybackPreviewProps(props);
        const { View } = require('react-native');
        return <View testID="mock-best-cut-preview" />;
    },
}));
jest.mock('../src/lib/music/useMusicPlayer', () => ({
    useMusicPlayer: () => ({ state: mockPlayerState, play: jest.fn(), prepare: jest.fn(), pause: jest.fn(), seek: jest.fn() }),
}));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/lib/appCache', () => ({
    getCacheUser: () => 'user-a',
    subscribeCacheUser: () => () => {},
}));

void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.StyleSheet];

const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');

let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    setLocaleFromDevice(['en']);
    mockPlayerState = { state: 'playing', position: 1, duration: 0, retryAt: undefined };
    mockBalance = 4326;
    mockVideoPlayer.play.mockClear();
    mockVideoPlayer.currentTime = 0;
    mockPlaybackPreviewProps.mockClear();
    clearPosters();
    root = createRoot();
});
afterEach(async () => {
    jest.useRealTimers();
    await act(async () => root.unmount());
});

test('a moved end frame keeps its photo in the new image slot', async () => {
    const model: CatalogModel = { id: 'edit', name: 'Edit', modality: 'image-to-image', credits: 12, gated: false,
        durations: [], capabilities: { inputs: {}, media: { image: { required: true } } } };
    rememberUploadPreview('uploads/frame.jpg', 'file:///tmp/frame.jpg');
    const result = acceptedReferences(model, [{ slot: 'endImage', origin: 'upload', key: 'uploads/frame.jpg' }]);
    expect(result).toMatchObject({ adjusted: 1, removed: 0, references: [{ slot: 'image' }] });
    await act(async () => root.render(<SourceTiles onPick={jest.fn()} items={[
        { key: 'image', label: 'Image', filled: true, references: result.references, content: null },
    ]} />));
    expect(root.container.queryAll(n => n.props.testID === 'source-tile-thumb' && n.props.source?.uri === 'file:///tmp/frame.jpg')).toHaveLength(1);
});

test('UAT-P4-01: direct image template preserves banner info and SourceTiles renders real uploaded & Library thumbnails', async () => {
    const params = {
        ...templateParams({ title: 'FOREST LIGHT', needs: null, posterUrl: 'https://veyrnox.ai/templates/forest.webp' }),
        tmodel: 'nano-banana-a1',
    };
    const info = activeTemplate(params, 'nano-banana-pro-edit-lite', ['veyrnox.ai']);
    expect(info).toMatchObject({ title: 'FOREST LIGHT', poster: 'https://veyrnox.ai/templates/forest.webp' });

    rememberUploadPreview('uploads/dog.jpg', 'file:///tmp/dog.jpg');
    const mockApi = { request: jest.fn(async () => ({ url: 'https://files.test/lib.jpg', mime_type: 'image/jpeg' })) } as unknown as ApiClient;
    await act(async () => root.render(
        <SourceTiles
            api={mockApi}
            onPick={jest.fn()}
            items={[
                { key: 'image', label: 'Image', filled: true, references: [{ slot: 'image', origin: 'upload', key: 'uploads/dog.jpg' }], content: null },
                { key: 'endImage', label: 'Library', filled: true, references: [{ slot: 'endImage', origin: 'asset', asset_id: 'asset-123' }], content: null },
            ]}
        />,
    ));
    expect(root.container.queryAll(n => n.props.testID === 'source-tile-thumb')).toHaveLength(2);
    expect(root.container.queryAll(n => n.props.source?.uri === 'file:///tmp/dog.jpg')).toHaveLength(1);
    rememberUploadPreview('uploads/dog.jpg', null);
});

test('PR-3321: single-file SourcePicker renders real portrait thumbnail for handed-off template upload key', async () => {
    rememberUploadPreview('uploads/pumpkin-portrait.jpg', 'file:///tmp/pumpkin-portrait.jpg');
    const mockApi = { request: jest.fn(async () => ({})) } as unknown as ApiClient;
    await act(async () => root.render(
        <SourcePicker
            slot={{ slot: 'image', kind: 'image', label: 'Photo 1', required: true, maxFiles: 1, minSide: 256 }}
            api={mockApi}
            drawable={false}
            replaceable
            initialReady
            initialUploadKey="uploads/pumpkin-portrait.jpg"
            onChange={jest.fn()}
            onBusy={jest.fn()}
        />,
    ));
    expect(root.container.queryAll(n => n.props.source?.uri === 'file:///tmp/pumpkin-portrait.jpg')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.name === 'image')).toHaveLength(0);
    rememberUploadPreview('uploads/pumpkin-portrait.jpg', null);
});

test('UAT-P4-02: swap preview parses video clip URL alongside poster', () => {
    const parsed = parseSwapPreview({
        template: { id: 'community-action-hero-strut', name: 'Action Hero Strut', clip: { video: '/showcase/hero.mp4', poster: '/showcase/hero.webp', aspectRatio: '600 / 1066' } },
    }, 'https://veyrnox.ai');
    expect(parsed).toEqual({
        title: 'Action Hero Strut',
        posterUrl: 'https://veyrnox.ai/showcase/hero.webp',
        videoUrl: 'https://veyrnox.ai/showcase/hero.mp4',
        ratio: 600 / 1066,
    });
});

test('UAT-P4-04 & MOB-05-01: SongCover renders deterministic album artwork when no uploaded cover image exists', async () => {
    await act(async () => root.render(<SongCover seed="song-paper-lanterns" title="Paper Lanterns" />));
    expect(root.container.queryAll(n => n.props.testID === 'song-cover-artwork')).toHaveLength(1);
    expect(textOf(root.container)).toContain('P');
});

test('MOB-05-03: previewJobIdForVideo prefers finished join job and falls back to first succeeded shot', () => {
    const base = {
        id: 'mv-1', idempotency_key: 'k', status: 'stored' as const, aspect: '9:16' as const, length_seconds: 15,
        song_title: 'Harbour Lights', redo_of: null, created_at: '2026-12-15T00:00:00Z',
        shots: [{ ordinal: 1, job_id: 'shot-1', state: 'succeeded' as const, error_code: null, credits: 5, refunded: false, reused: false }],
        join: { job_id: 'join-1', state: 'succeeded' as const, refunded: false },
        receipt: [], charged_credits: 10, refunded_credits: 0, can_cancel: false, can_redo: true,
    };
    expect(previewJobIdForVideo(base)).toBe('join-1');
    expect(previewJobIdForVideo({ ...base, join: { job_id: 'join-1', state: 'running', refunded: false } })).toBe('shot-1');
});

test('MOB-08-03: Dialogue Studio falls back cleanly to active qwen3-tts when elevenlabs-dialogue is retired', () => {
    const qwen: CatalogModel = {
        id: 'qwen3-tts', name: 'Qwen3 TTS', modality: 'text-to-speech', credits: 3, gated: false, durations: [],
        capabilities: { inputs: { prompt: { max: 600 } } },
    };
    const resolved = activeDialogueModel([qwen]);
    expect(resolved).toEqual({ model: qwen, fallback: true });
    const req = buildDialogueFallbackRequest([{ speaker: 'Ana', text: 'Hello there' }, { speaker: 'Ben', text: 'Hi back' }], qwen);
    expect(req).toMatchObject({ modelId: 'qwen3-tts', prompt: 'Ana: Hello there\nBen: Hi back', extraInputs: { tts_voice: 'Cherry' }, confirmedCredits: 3 });
});

test('MOB-04-01: LibraryVideoPreview stays transparent until onFirstFrameRender fires to prevent solid black boxes', async () => {
    await act(async () => root.render(<LibraryVideoPreview url="https://files.test/clip.mp4" />));
    const wrapper = () => root.container.queryAll(n => n.props.testID === 'library-video-preview')[0];
    expect(RN.StyleSheet.flatten(wrapper().props.style).opacity).toBe(0);
    const videoView = root.container.queryAll(n => n.props.testID === 'mock-video-view')[0];
    await act(async () => videoView.props.onFirstFrameRender());
    expect(RN.StyleSheet.flatten(wrapper().props.style).opacity).toBeUndefined();
});

test('UAT-P4-05: UploadLimitNote matches 8-file model capacity and MusicPlayer shows elapsed time and announces 1 second', async () => {
    const model8: CatalogModel = {
        id: 'nano-banana-pro-edit-lite', name: 'Nano Banana Pro Edit Lite', modality: 'image-to-image', credits: 12, gated: false, durations: [],
        capabilities: { media: { image: { required: false, maxFiles: 8 } } },
    };
    await act(async () => root.render(<UploadLimitNote model={model8} />));
    expect(textOf(root.container)).toContain('Up to 8 files');

    await act(async () => root.render(<MusicPlayer input={{ songId: 'song-1', jobId: 'job-1', start: 0 }} />));
    expect(textOf(root.container)).toContain('0:01');
    const progress = root.container.queryAll(n => n.props.accessibilityRole === 'progressbar')[0];
    expect(progress.props.accessibilityLabel).toBe('1 second');
});

test('MOB-12-03: Beats Add a track submenu wraps labels cleanly while keeping full VoiceOver label', async () => {
    await act(async () => root.render(<MusicAddTrackTray disabled={false} onDevice={jest.fn()} onRecord={jest.fn()} onInstrument={jest.fn()} onSounds={jest.fn()} />));
    const deviceBtn = root.container.queryAll(n => n.props.testID === 'music-add-track-device')[0];
    expect(deviceBtn.props.accessibilityLabel).toBe('Import audio from Files or this device');
    expect(textOf(deviceBtn)).toBe('Import audio');
    const labelText = deviceBtn.queryAll(n => n.props.numberOfLines !== undefined)[0];
    expect(labelText.props.numberOfLines).toBe(2);
});

test('MOB-CREATE-COPY-01: Create wording replaces Make and active AI Music Video tab never clips on the left', async () => {
    expect(t('create.firstRun.makeTitle')).toBe('What do you want to create?');
    expect(t('create.firstGoal.image')).toBe('Create an image');
    expect(t('create.firstGoal.video')).toBe('Create a video');
    expect(t('create.firstGoal.audio')).toBe('Create a Song');
    expect(t('create.firstRun.journey.make')).toBe('Create');
    expect(t('create.goal.musicVideo')).toBe('Create an AI Music Video');
    expect(t('create.goal.song')).toBe('Create a Song');
    expect(t('music.video.home.create')).toBe('Create a music video');
    expect(t('music.video.receipt.create')).toBe('Create the video');

    const scrollTo = jest.spyOn(RN.ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    try {
        await act(async () => root.render(<CreateTypeTabs value="musicVideo" onChange={jest.fn()} onStudio={jest.fn()} />));
        const scroller = root.container.queryAll(n => n.props.accessibilityRole === 'tablist')[0];
        const tabs = root.container.queryAll(n => n.props.accessibilityRole === 'tab');
        // Wide active musicVideo tab (width 240 > viewport 200) must clamp to its leading edge, never past tab.x
        await act(async () => {
            scroller.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
            scroller.props.onContentSizeChange(760);
            tabs[2].props.onLayout({ nativeEvent: { layout: { x: 180, width: 240 } } });
        });
        const lastCall = scrollTo.mock.calls.at(-1)?.[0] as { x: number };
        expect(lastCall.x).toBeLessThanOrEqual(180);
    } finally {
        scrollTo.mockRestore();
    }
});

test('MOB-HEADER-CONSISTENCY-01: headerCreditsOptions hides iOS shared background and renders unified live Credits pill', async () => {
    const prevOS = RN.Platform.OS;
    Object.defineProperty(RN.Platform, 'OS', { value: 'ios', configurable: true });
    try {
        const opts = headerCreditsOptions({ palette: studioColors });
        expect(typeof opts.headerRight).toBe('function');
        const items = (opts as { unstable_headerRightItems?: () => { type: string; hidesSharedBackground: boolean; element: unknown }[] }).unstable_headerRightItems?.();
        expect(items).toHaveLength(1);
        expect(items?.[0]).toMatchObject({ type: 'custom', hidesSharedBackground: true });
        const hiddenOpts = headerCreditsOptions({ hidden: true });
        expect(hiddenOpts.headerRight()).toBeNull();
        expect((hiddenOpts as { unstable_headerRightItems?: () => unknown[] }).unstable_headerRightItems?.()).toEqual([]);
    } finally {
        Object.defineProperty(RN.Platform, 'OS', { value: prevOS, configurable: true });
    }
    await act(async () => root.render(<HeaderCredits palette={studioColors} />));
    expect(textOf(root.container)).toContain('4,326');
});

test('MOB-BESTCUT-DEVICE-01: iPhone Camera Roll .mov metadata normalizes cleanly for editor validation and speech upload', () => {
    expect(bestCutVideoMime({ uri: 'file:///DCIM/IMG_0203.mov', name: 'IMG_0203.mov', mimeType: 'video/quicktime' })).toBe('video/quicktime');
    expect(bestCutVideoMime({ uri: 'file:///DCIM/IMG_0203.MOV', name: 'IMG_0203.MOV', mimeType: 'VIDEO/QUICKTIME; codecs=hvc1' })).toBe('video/quicktime');
    expect(bestCutVideoMime({ uri: 'file:///DCIM/IMG_0203.mov', name: 'IMG_0203.mov', mimeType: null })).toBe('video/quicktime');
    expect(bestCutVideoMime({ uri: 'file:///DCIM/IMG_0203.mov', name: 'IMG_0203.mov', mimeType: 'application/octet-stream' })).toBe('video/quicktime');
    expect(speechUploadContentType('video/quicktime')).toBe('video/mp4');
    expect(speechUploadContentType('VIDEO/QUICKTIME; codecs=hvc1')).toBe('video/mp4');

    // Seeded iOS timeline clip with undefined optional keys and missing dimensions must pass validateAgentTimeline
    const tl = emptyTimeline();
    const id = 'l-11111111-1111-4111-8111-111111111111';
    tl.media[id] = { id, kind: 'video', name: 'IMG_0203.mov', frames: 420, hasAudio: true, width: undefined, height: undefined, folder: undefined };
    tl.video.push({ id: 'v1', mediaId: id, start: 0, len: 420, in: 0, trackId: 'video-0', volume: 1, rate: 1, transition: 0 });
    const clips = bestCutProjectClips(tl, { [id]: { file: `file:///project/${id}.mov`, type: 'video/quicktime', size: 14_000_000, seconds: 14, verified: true } });
    expect(clips).toHaveLength(1);
    expect(validateAgentTimeline(bestCutBefore(clips.map(c => c.media)))).toBeNull();
});

test('MOB-BESTCUT-PROGRESS-UX-01: BestCutProgressCard ignores estimated fractions and shows elapsed time and rotating tips', async () => {
    const uploadStart = bestCutProgressFraction(1, 0, 'uploading', 0);
    const uploadHalf = bestCutProgressFraction(1, 0, 'uploading', 0.5);
    const preflight = bestCutProgressFraction(1, 0, 'preflight');
    const transcribing0 = bestCutProgressFraction(1, 0, 'transcribing', 0, 0);
    const transcribing3 = bestCutProgressFraction(1, 0, 'transcribing', 0, 3);
    const complete = bestCutProgressFraction(1, 0, 'complete');
    expect(uploadStart).toBeGreaterThan(0);
    expect(uploadHalf).toBeGreaterThan(uploadStart);
    expect(preflight).toBeGreaterThan(uploadHalf);
    expect(transcribing0).toBeGreaterThan(preflight);
    expect(transcribing3).toBeGreaterThan(transcribing0);
    expect(transcribing3).toBeLessThan(1);
    expect(complete).toBe(1);

    jest.useFakeTimers();
    const mockApi = { request: jest.fn(), getBalance: jest.fn() } as unknown as ApiClient;
    const tl = emptyTimeline();
    tl.media['l-1'] = { id: 'l-1', kind: 'video', name: 'IMG_0203.mov', frames: 420, hasAudio: true, width: 1080, height: 1920 };
    tl.video.push({ id: 'v1', mediaId: 'l-1', start: 0, len: 420, in: 0, trackId: 'video-0', volume: 1, rate: 1, transition: 0 });
    await act(async () => root.render(
        <BestCutProgressCard
            progress={{ phase: 'transcribing', index: 0, fraction: 0.42, refunded: 0 }}
            timeline={tl}
            api={mockApi}
            frameStore={createFrameStore()}
            localMediaUris={{ 'l-1': 'file:///IMG_0203.mov' }}
            notifyWhenReady={false}
            onEnableNotifications={jest.fn()}
            onPauseAddNotes={jest.fn()}
            onCancel={jest.fn()}
        />,
    ));
    expect(root.container.queryAll(n => n.props.testID === 'best-cut-spinner').length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.props.testID === 'mock-best-cut-preview')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.testID === 'best-cut-progress-percent')).toHaveLength(0);
    expect(textOf(root.container.queryAll(n => n.props.testID === 'best-cut-progress-stage')[0])).toBe(t('bestCut.stageCreating'));
    expect(textOf(root.container.queryAll(n => n.props.testID === 'best-cut-progress-elapsed')[0])).toBe('0:00 elapsed');
    expect(textOf(root.container.queryAll(n => n.props.testID === 'best-cut-progress-tip')[0])).toContain(t('bestCut.tip1'));

    await act(async () => { jest.advanceTimersByTime(6000); });
    expect(textOf(root.container.queryAll(n => n.props.testID === 'best-cut-progress-elapsed')[0])).toBe('0:06 elapsed');
    expect(textOf(root.container.queryAll(n => n.props.testID === 'best-cut-progress-tip')[0])).toContain(t('bestCut.tip2'));
});

test('QA-FIX-02: ChatComposerDeck tightens icon-only button chrome and compact chips so Prompt writer fits cleanly on 402pt width', async () => {
    await act(async () => root.render(
        <ChatComposerDeck
            model={{ id: 'gpt-6-luna', name: 'GPT-6 Luna', maker_label: 'OpenAI', credits_per_reply: 2, gated: false, options: {} }}
            options={{ thinking: false, web: false }}
            draft=""
            price={2}
            canSend={false}
            sending={false}
            stopping={false}
            images={[]}
            imageExtra={1}
            maxImages={4}
            placeholder="Describe what you want to create"
            agentMode="auto"
            skillName="Prompt writer"
            onDraft={jest.fn()}
            onModel={jest.fn()}
            onOptions={jest.fn()}
            onLibrary={jest.fn()}
            onPhotos={jest.fn()}
            onRemoveImage={jest.fn()}
            onAgentMode={jest.fn()}
            onSkills={jest.fn()}
            onSubject={jest.fn()}
            onMake={jest.fn()}
            onSend={jest.fn()}
            onStop={jest.fn()}
        />,
    ));
    const plusButton = root.container.queryAll(n => n.props.accessibilityLabel === t('chat.make.title'))[0];
    const sendButton = root.container.queryAll(n => n.props.accessibilityLabel === plural('chat.sendPrice', 2))[0];
    expect(RN.StyleSheet.flatten(plusButton.props.style)).toMatchObject({ width: 44, paddingHorizontal: 0 });
    expect(RN.StyleSheet.flatten(sendButton.props.style)).toMatchObject({ width: 44, paddingHorizontal: 0 });
    const skillChip = root.container.queryAll(n => n.props.testID === 'chat-composer-skill-chip')[0];
    expect(textOf(skillChip)).toBe('Prompt writer');
    const chipPill = skillChip.children[0] as TestInstance;
    expect(RN.StyleSheet.flatten(chipPill.props.style)).toMatchObject({ paddingHorizontal: 4, gap: 2 });
});

test('QA-FIX-04: Vibe Check English strings use Create wording consistently', () => {
    expect(t('vibe.goal.title')).toBe('What do you want to create first?');
    expect(t('vibe.goal.music_video')).toBe('Create a music video');
    expect(t('vibe.goal.meme')).toBe('Create a social ad');
    expect(t('vibe.goal.bedtime')).toBe('Create a bedtime tale');
    expect(t('vibe.audience.title')).toBe('Finish the sentence: I create things for ...');
    expect(t('vibe.card.first')).toBe('Create my first one');
});

test('QA-FIX-05: SongCover falls back to deterministic album artwork when its cover URI fails to load', async () => {
    await act(async () => root.render(<SongCover uri="https://files.test/broken-cover.jpg" seed="song-paper-lanterns" title="Paper Lanterns" />));
    const img = root.container.queryAll(n => n.props.source?.uri === 'https://files.test/broken-cover.jpg')[0];
    expect(img).toBeDefined();
    expect(root.container.queryAll(n => n.props.testID === 'song-cover-artwork')).toHaveLength(0);

    await act(async () => img.props.onError());
    expect(root.container.queryAll(n => n.props.source?.uri)).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.testID === 'song-cover-artwork')).toHaveLength(1);
    expect(textOf(root.container)).toContain('P');

    await act(async () => root.render(<SongCover uri="https://files.test/fresh-cover.jpg" seed="song-paper-lanterns" title="Paper Lanterns" />));
    expect(root.container.queryAll(n => n.props.source?.uri === 'https://files.test/fresh-cover.jpg')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.testID === 'song-cover-artwork')).toHaveLength(0);
});

test('UAT-P4-01 & MOB-CREATE-REF-BG-01 (PASS 3): multi-image SourceTiles and SourcePicker render real thumbnails for every attached upload and Library photo', async () => {
    rememberUploadPreview('uploads/p1.jpg', 'file:///tmp/p1.jpg');
    rememberUploadPreview('uploads/p2.jpg', 'file:///tmp/p2.jpg');
    const mockApi = { request: jest.fn(async () => ({ url: 'https://files.test/lib-3.jpg', mime_type: 'image/jpeg' })) } as unknown as ApiClient;
    try {
        await act(async () => root.render(
            <SourceTiles
                api={mockApi}
                onPick={jest.fn()}
                items={[
                    {
                        key: 'image',
                        label: 'Image',
                        filled: true,
                        maxFiles: 8,
                        references: [
                            { slot: 'image', origin: 'upload', key: 'uploads/p1.jpg' },
                            { slot: 'image', origin: 'upload', key: 'uploads/p2.jpg' },
                            { slot: 'image', origin: 'asset', asset_id: 'asset-3' },
                        ],
                        content: null,
                    },
                ]}
            />,
        ));
        expect(root.container.queryAll(n => n.props.testID === 'source-tile-thumb')).toHaveLength(3);
        expect(root.container.queryAll(n => n.props.source?.uri === 'file:///tmp/p1.jpg')).toHaveLength(1);
        expect(root.container.queryAll(n => n.props.source?.uri === 'file:///tmp/p2.jpg')).toHaveLength(1);

        // References sheet (SourcePicker) also displays real local thumbnail for handed-off upload references (never bare icon:image)
        await act(async () => root.render(
            <SourcePicker
                slot={{ slot: 'image', kind: 'image', label: 'Image', required: true, maxFiles: 8 }}
                api={mockApi}
                references={[{ slot: 'image', origin: 'upload', key: 'uploads/p1.jpg' }]}
                onReferences={jest.fn()}
                onChange={jest.fn()}
                onLibrary={jest.fn()}
                onBusy={jest.fn()}
            />,
        ));
        expect(root.container.queryAll(n => n.props.source?.uri === 'file:///tmp/p1.jpg')).toHaveLength(1);
    } finally {
        rememberUploadPreview('uploads/p1.jpg', null);
        rememberUploadPreview('uploads/p2.jpg', null);
    }
});

test('MOB-CREATE-REF-BG-01 (PASS 3): modelChoices keeps standard Create Image models reachable when on Background Removal or an Edit tool', () => {
    const nano: CatalogModel = { id: 'nano-banana-kie', name: 'Nano Banana', modality: 'text-to-image', credits: 5, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 500 } }, media: {} } };
    const seedream: CatalogModel = { id: 'seedream-4', name: 'Seedream 4', modality: 'text-to-image', credits: 6, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 500 } }, media: {} } };
    const bgRemove: CatalogModel = { id: 'background-remove-fast', name: 'Background Removal Fast', modality: 'image-to-image', credits: 1, gated: false, durations: [], capabilities: { inputs: {}, media: { image: { required: true } } } };
    const nanoEdit: CatalogModel = { id: 'nano-banana-pro-edit-grsai', name: 'Nano Banana Pro Edit Lite', modality: 'image-to-image', credits: 12, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 500 } }, media: { image: { required: true } } } };
    const catalog = [nano, seedream, bgRemove, nanoEdit];
    expect(modelChoices(catalog, bgRemove, true).map(m => m.id)).toEqual(expect.arrayContaining(['nano-banana-kie', 'seedream-4', 'nano-banana-pro-edit-grsai']));
    expect(modelChoices(catalog, nanoEdit, true).map(m => m.id)).toEqual(expect.arrayContaining(['nano-banana-kie', 'seedream-4', 'nano-banana-pro-edit-grsai']));
});

test('MOB-04-01 (PASS 3): posterFor skips black opening frames while LibraryMedia safely starts posterless previews hidden', async () => {
    expect(posterCandidateTimes(0.4)).toEqual([0.2]);
    expect(posterCandidateTimes(8)).toEqual([1.5, 4, 6]);

    const blackFrame = { width: 480, height: 480, requestedTime: 1.5, actualTime: 1.5 } as any;
    const brightFrame = { width: 480, height: 480, requestedTime: 4, actualTime: 4 } as any;
    const generate = jest.fn()
        .mockResolvedValueOnce([blackFrame])
        .mockResolvedValueOnce([brightFrame]);
    const release = jest.fn();
    const deps = {
        createPlayer: jest.fn(() => ({ status: 'readyToPlay', duration: 8, addListener: () => ({ remove: jest.fn() }), generateThumbnailsAsync: generate, release })),
        isDarkFrame: (frame: any) => frame === blackFrame,
    } as any;
    const picked = await posterFor('video-fade-in', 'https://files.test/fade.mp4', deps);
    expect(picked).toBe(brightFrame);
    expect(generate.mock.calls.map(c => c[0])).toEqual([[1.5], [4]]);

    const allBlackGenerate = jest.fn().mockResolvedValue([blackFrame]);
    const allBlackDeps = {
        createPlayer: jest.fn(() => ({ status: 'readyToPlay', duration: 8, addListener: () => ({ remove: jest.fn() }), generateThumbnailsAsync: allBlackGenerate, release: jest.fn() })),
        isDarkFrame: () => true,
    } as any;
    expect(await posterFor('video-all-black', 'https://files.test/black.mp4', allBlackDeps)).toBeNull();

    // A posterless preview starts behind VideoCover and stays transparent until its first video frame renders.
    const videoJob = { job_id: 'v1', state: 'succeeded' as const, credits: 23, model_id: 'veo-3.1-lite', created_at: '2026-12-15', has_asset: true };
    const link = { kind: 'file' as const, url: 'https://files.test/fade.mp4', mime: 'video/mp4', expiresAt: '2099-01-01' };
    await act(async () => root.render(<LibraryMedia job={videoJob} kind="video" link={link} poster={null} moving />));
    expect(root.container.queryAll(n => n.props.testID === 'video-cover')).toHaveLength(1);
    const preview = root.container.queryAll(n => n.props.testID === 'library-video-preview');
    expect(preview).toHaveLength(1);
    expect(RN.StyleSheet.flatten(preview[0].props.style).opacity).toBe(0);

    // A new tile that already has a bright interior poster starts playback from that poster's timestamp.
    await act(async () => root.render(<LibraryMedia job={{ ...videoJob, job_id: 'v2' }} kind="video" link={link} poster={brightFrame} moving />));
    expect(root.container.queryAll(n => n.props.testID === 'library-video-preview')).toHaveLength(1);
    expect(mockVideoPlayer.currentTime).toBe(4);
});

test('PASS 3 P3 polish: BestCutProgressCard hides Approximate preview badge inside circle and secondary Make copy uses Create', async () => {
    const mockApi = { request: jest.fn(), getBalance: jest.fn() } as unknown as ApiClient;
    const tl = emptyTimeline();
    tl.media['l-1'] = { id: 'l-1', kind: 'video', name: 'IMG_0203.mov', frames: 420, hasAudio: true, width: 1080, height: 1920 };
    tl.video.push({ id: 'v1', mediaId: 'l-1', start: 0, len: 420, in: 0, trackId: 'video-0', volume: 1, rate: 1, transition: 0 });
    await act(async () => root.render(
        <BestCutProgressCard
            progress={{ phase: 'transcribing', index: 0, fraction: 0.3, refunded: 0 }}
            timeline={tl}
            api={mockApi}
            frameStore={createFrameStore()}
            localMediaUris={{ 'l-1': 'file:///IMG_0203.mov' }}
            notifyWhenReady={false}
            onEnableNotifications={jest.fn()}
            onPauseAddNotes={jest.fn()}
            onCancel={jest.fn()}
        />,
    ));
    expect(mockPlaybackPreviewProps).toHaveBeenCalledWith(expect.objectContaining({ showApproximateBadge: false }));

    expect(t('job.next.makeAnother')).toBe('Create another');
    expect(t('chat.make.title')).toBe('Create something');
    expect(t('chat.make.kind')).toBe('What to create');
    expect(t('chat.make.promptLabel')).toBe('What to create');
    expect(t('chat.make.button')).toBe('Create');
    expect(plural('chat.make.buttonLabel', 5)).toBe('Create it. Costs 5 credits.');
    expect(t('dialogue.adjust')).toBe('Adjust and create another');
    expect(t('speech.adjust')).toBe('Adjust and create another');
    expect(t('features.maketheexactthingyouneed')).toBe('Create the exact thing you need');
    expect(t('create.goalLabel')).toBe('What to create');
    expect(t('empty.library.action')).toBe('Create something');
});

test('attachment stays selected through failed lookup, recovery and image decode failure', async () => {
    const draw = async (api: ApiClient, local = false, asset = 'retry-photo') => {
        await act(async () => root.render(<SourceTiles api={api} onPick={jest.fn()} items={[{
            key: 'image', label: 'Photo', filled: true, content: null, references: local
                ? [{ slot: 'image', origin: 'upload', key: 'missing-uri' }]
                : [{ slot: 'image', origin: 'asset', asset_id: asset }],
        }]} />));
    };
    const button = () => root.container.queryAll(n => n.props.accessibilityLabel === 'Photo' && n.props.accessibilityRole === 'button')[0];
    const unavailable = () => {
        expect(button().props.accessibilityState.selected).toBe(true);
        expect(button().props.accessibilityHint).toContain(t('crunTemplates.previewUnavailable'));
        expect(button().queryAll(n => n.children.includes(t('crunTemplates.previewUnavailable'))).length).toBeGreaterThan(0);
        expect(button().queryAll(n => n.props.testID === 'icon:check')).toHaveLength(0);
    };
    await draw({ request: async () => { throw new Error('offline'); } } as unknown as ApiClient);
    unavailable();
    await draw({ request: async () => { throw new ApiError(403, 'held'); } } as unknown as ApiClient);
    unavailable();
    const limited = { request: jest.fn(async () => { throw new ApiError(429, 'rate_limited'); }) };
    await draw(limited as unknown as ApiClient);
    unavailable();
    await draw(limited as unknown as ApiClient, false, 'during-cooldown');
    expect(limited.request).toHaveBeenCalledTimes(1);
    unavailable();
    const api = { request: async () => ({ url: 'https://files.test/retry.jpg', mime_type: 'image/jpeg' }) } as unknown as ApiClient;
    await draw(api);
    const image = button().queryAll(n => n.props.source?.uri === 'https://files.test/retry.jpg')[0];
    await act(async () => image.props.onLoad());
    expect(button().props.accessibilityHint).toContain(t('attachFromDevice.previewReady'));
    expect(button().props.accessibilityHint).toContain(t('create.composer.opensOptions'));
    await act(async () => image.props.onError());
    unavailable();
    await draw(api, true);
    unavailable();
});
