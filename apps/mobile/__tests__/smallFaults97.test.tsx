import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import CreativeFeatureDetail from '../src/app/(app)/features/[slug]';
import { UploadLimitNote } from '../src/components/create/AttachMore';
import { ProjectDocumentCard } from '../src/components/projects/ProjectDocumentCard';
import { MediaLibraryGrid } from '../src/components/publish/MediaLibraryGrid';
import { t } from '../src/lib/i18n';
import { jobModelName } from '../src/lib/jobKind';
import type { CatalogModel } from '../src/lib/media';
import { detailText } from '../src/lib/publishTeam';

let mockSlug = 'lip-sync';
const mockPush = jest.fn(), mockCatalog = jest.fn(), mockPoster = jest.fn();
jest.mock('expo-router', () => ({ useIsFocused: () => true, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ slug: mockSlug, sourceJobId: 'job_1', sourceKind: 'audio' }), useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ addListener: () => ({ remove: () => undefined }) }), VideoView: () => null }));
jest.mock('expo-image', () => ({ Image: (props: object) => jest.requireActual('react').createElement('Picture', props) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: () => mockCatalog(), mediaApi: () => ({ getAsset: async () => ({ url: 'https://example.test/a.mp4' }) }) }));
jest.mock('../src/lib/videoPoster', () => ({ posterFor: (...args: unknown[]) => mockPoster(...args), clearPosters: () => undefined }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
void [RN.View, RN.Pressable, RN.Text, RN.ScrollView, RN.TextInput];

let root: Root;
const words = (node: any): string => typeof node === 'string' ? node : node.children.map(words).join('');
const screen = () => words(root.container);
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && (n.props.accessibilityLabel === label || words(n) === label))[0];
const press = async (label: string) => act(async () => button(label).props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const avatar = { id: 'kling-avatar-v2', name: 'Avatar', modality: 'image-to-video', credits: 9, capabilities: { inputs: {}, media: { image: { required: true }, audio: { required: true } } } };
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); mockSlug = 'lip-sync'; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

describe('a guided tool whose model is not offered', () => {
    test.each(['lip-sync', 'video-dubbing'])('%s says so and leads to a tool that works', async slug => {
        mockSlug = slug; mockCatalog.mockResolvedValue([avatar]);
        await act(async () => root.render(<CreativeFeatureDetail />));
        expect(screen()).toContain(t('features.toolUnavailable'));
        expect(screen()).not.toContain(t('features.checkingtheliveuploadrequirements'));
        expect(button(t('features.continuetofinalreview'))).toBeUndefined();
        await press(t('features.openTool', { tool: t('creativeFeatures.aITalkingPhotoGenerator') }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/features/[slug]', params: { slug: 'ai-talking-photo-generator', sourceJobId: 'job_1', sourceKind: 'audio' } });
    });
    test('a tool without a named other tool leads to the list', async () => {
        mockSlug = 'talking-avatar'; mockCatalog.mockResolvedValue([]);
        await act(async () => root.render(<CreativeFeatureDetail />));
        await press(t('features.openTool', { tool: t('features.creativetools') }));
        expect(mockPush).toHaveBeenCalledWith('/features');
    });
});

describe('a guided tool whose check does not finish', () => {
    const failed = () => {
        expect(screen()).toContain(t('catalog.failed'));
        expect(screen()).not.toContain(t('features.checkingtheliveuploadrequirements'));
        expect(screen()).not.toContain(t('features.toolUnavailable'));
        expect(button(t('features.continuetofinalreview')).props.accessibilityState).toMatchObject({ disabled: true });
    };
    test('an error ends the check and Try again repeats it', async () => {
        mockSlug = 'talking-avatar'; mockCatalog.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([avatar]);
        await act(async () => root.render(<CreativeFeatureDetail />));
        failed();
        await press(t('recovery.retry'));
        expect(screen()).not.toContain(t('catalog.failed'));
        expect(mockCatalog).toHaveBeenCalledTimes(2);
        expect(button(t('features.continuetofinalreview')).props.accessibilityState).toMatchObject({ disabled: false });
    });
    test('no answer ends the check after a time limit', async () => {
        jest.useFakeTimers(); mockSlug = 'talking-avatar'; mockCatalog.mockReturnValue(new Promise(() => undefined));
        await act(async () => root.render(<CreativeFeatureDetail />));
        expect(screen()).toContain(t('features.checkingtheliveuploadrequirements'));
        await act(async () => { jest.advanceTimersByTime(20000); });
        failed();
    });
});

test('the upload limit names the number of files the picker takes', async () => {
    const model = (media: object) => ({ id: 'm', name: 'M', modality: 'image-to-image', credits: 3, gated: false, durations: [], capabilities: { inputs: {}, media } }) as unknown as CatalogModel;
    await act(async () => root.render(<UploadLimitNote model={model({ image: { required: true, maxFiles: 8 } })} />));
    expect(screen()).toContain('Up to 8 files.');
    // One creation takes at most 12 files, whatever the slots add up to.
    await act(async () => root.render(<UploadLimitNote model={model({ image: { maxFiles: 9 }, video: { maxFiles: 3 }, audio: { maxFiles: 3 } })} />));
    expect(screen()).toContain('Up to 12 files.');
});

describe('Activity detail', () => {
    test.each([
        [{ network: 'instagram' }, 'Instagram'],
        ['{"network":"instagram"}', 'Instagram'],
        [{ network: 'tiktok', mode: 'direct' }, 'TikTok'],
        [{ targets: 1 }, '1 account'],
        [{ targets: 3 }, '3 accounts'],
        [{ role: 'editor' }, 'Editor'],
        [{ post_id: '0b6f8a52' }, null],
        ['{"broken', null],
        [['a'], null],
        ['Post was approved', 'Post was approved'],
    ])('%j reads %s', (detail, expected) => expect(detailText(detail)).toBe(expected));
});

test('each picture shape is a separate choice as wide as its words', async () => {
    const edit = jest.fn();
    const doc = { draft: { brief: '', aspectRatio: '16:9', frameRate: 30 }, head: null, status: null, phase: 'idle', edit, saveNow: jest.fn() } as any;
    await act(async () => root.render(<ProjectDocumentCard doc={doc} />));
    const group = root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup' && n.props.accessibilityLabel === t('projectDocument.aspectRatio'))[0];
    expect(RN.StyleSheet.flatten(group.props.style).flexWrap).toBe('wrap');
    const choices = group.queryAll(n => n.props.accessibilityRole === 'radio');
    expect(choices).toHaveLength(5);
    expect(choices.map(n => n.props.accessibilityState.checked)).toEqual([true, false, false, false, false]);
    for (const n of choices) expect(RN.StyleSheet.flatten(n.props.style).flex).toBeUndefined();
    await act(async () => choices[1].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(edit).toHaveBeenCalledWith({ aspectRatio: '9:16' });
});

test('every page has a title, so a file name can never be the heading', () => {
    const folder = join(__dirname, '../src/app/(app)'), layout = readFileSync(join(folder, '_layout.tsx'), 'utf8');
    const pages = (dir: string): string[] => readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? name === '(tabs)' ? [] : pages(path) : /\.tsx$/.test(name) && name !== '_layout.tsx' ? [path] : [];
    });
    const names = (text: string) => /Stack\.Screen|<Redirect|<PublicShell|setOptions/.test(text);
    // A short page file may leave the title to the component it shows.
    const shown = (path: string, text: string) => [...text.matchAll(/from '(\.[^']+)'/g)].map(m => join(path, '..', `${m[1]}.tsx`)).filter(existsSync);
    const untitled = pages(folder).filter(path => {
        const file = readFileSync(path, 'utf8');
        return !layout.includes(`name="${relative(folder, path).replace(/\.tsx$/, '')}"`) && !names(file)
            && !(file.split('\n').length < 12 && shown(path, file).some(part => names(readFileSync(part, 'utf8'))));
    });
    expect(untitled.map(path => relative(folder, path))).toEqual([]);
});

test('a vocal split is never named with a computer code', () => {
    expect(jobModelName({ model_id: 'mureka-stems-v3', model_name: 'mureka-stems-v3' }, [])).toBe(t('musicActions.stems.title'));
    expect(jobModelName({ model_id: 'mureka-stems-v3' }, [])).toBe(t('musicActions.stems.title'));
    expect(jobModelName({ model_id: 'old', model_name: 'Old model' }, [])).toBe('Old model');
});

test.each([true, false])('a video in New post shows a picture from the video (made: %s)', async made => {
    mockPoster.mockResolvedValue(made ? { frame: 1 } : null);
    const pick = { kind: 'job', job: { job_id: 'v1', created_at: '2026-12-01' }, mediaType: 'video', name: 'Clip' } as any;
    await act(async () => root.render(<MediaLibraryGrid api={{} as any} picks={[pick]} choices={[]} max={1} disabled={false} onToggle={jest.fn()} />));
    expect(mockPoster).toHaveBeenCalledWith('v1', 'https://example.test/a.mp4');
    const pictures = root.container.queryAll(n => n.type === 'Picture');
    expect(pictures.filter(n => JSON.stringify(n.props.source) === '{"frame":1}')).toHaveLength(made ? 1 : 0);
    // The file itself is a video, which a picture view cannot show.
    expect(pictures.filter(n => String(n.props.source?.uri).includes('a.mp4'))).toHaveLength(0);
});
