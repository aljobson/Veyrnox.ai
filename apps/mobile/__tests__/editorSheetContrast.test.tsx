import { fittedCanvas } from '../src/components/editor/BestCutCanvas';
import { OpeningComparison } from '../src/components/editor/OpeningComparison';
import { act, type ReactElement } from 'react';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'test-renderer';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { AssetPackLibrarySheet } from '../src/components/editor/assetPacks/AssetPackLibrarySheet';
import { BestCutConsent } from '../src/components/editor/BestCutConsent';
import { BestCutResult } from '../src/components/editor/BestCutResult';
import { EditorCleanVoiceSheet } from '../src/components/editor/EditorCleanVoiceSheet';
import { EditorCoverSheet } from '../src/components/editor/EditorCoverSheet';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { EditorSaveSheets } from '../src/components/editor/EditorSaveSheets';
import { EditorStemSheet } from '../src/components/editor/EditorStemSheet';
import { EditorTour } from '../src/components/editor/EditorTour';
import { EditorTrimSheet } from '../src/components/editor/EditorTrimSheet';
import { EditorVersionsSheet } from '../src/components/editor/EditorVersionsSheet';
import { CustomFontLibrarySheet } from '../src/components/editor/fonts/CustomFontLibrarySheet';
import { ServerExportSheet } from '../src/components/editor/ServerExportSheet';
import { SimpleEditorSheet } from '../src/components/editor/SimpleEditorChrome';
import { VoiceoverSheet } from '../src/components/editor/VoiceoverSheet';
import { t } from '../src/lib/i18n';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { getAppearance } from '../src/theme';
import { textContrast } from './helpers/editorSheets';

let mockScheme: 'light' | 'dark' = 'light', mockVoice: object, mockExport: object;
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-key-123456' }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({}) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorStems', () => ({ ...jest.requireActual('../src/lib/editorStems'), stemMedia: async () => null }));
jest.mock('../src/lib/editorAssetPackCatalog', () => ({ editorAssetPackCatalog: { list: async () => [mockPack] } }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('../src/components/editor/useVoiceoverRecorder', () => ({ useVoiceoverRecorder: () => ({ start: jest.fn(), stop: jest.fn(), add: jest.fn(), close: jest.fn(), discard: jest.fn(), togglePlayback: jest.fn(),
    phase: 'idle', take: null, message: null, playing: false, stopping: false, limit: 600, elapsed: 3, metering: -30, ...mockVoice }) }));
jest.mock('../src/components/editor/useServerExport', () => ({ ...jest.requireActual('../src/components/editor/useServerExport'), useServerExport: () => ({ phase: 'idle', message: null, progress: .4, preferencesReady: true, job: null, resolution: '1080p', limits: { '1080p': 120 },
    blocked: [], quote: null, files: [], credits: 17, needsCredits: false, unavailable: false, ...mockExport }) }));

const mockPack = { version: 1, id: 'pack', name: 'Studio Kit', capabilities: [], assets: [{ id: 'asset', name: 'Blue Backdrop', file: 'backdrop.png', kind: 'image', category: 'Photos', tags: ['blue'], sha256: 'a'.repeat(64),
    attribution: { credit: 'Creator', usage: 'Licensed for this edit', url: 'https://example.test/licence' } }] };
const family = `VXFont_${'a'.repeat(64)}`, fn = jest.fn(), problem = 'Something went wrong.';
const font = { family, name: 'Studio Serif', sourceName: 'studio-serif.ttf', sha256: 'a'.repeat(64), bytes: 1024, format: 'ttf', rights: { credit: 'Studio Type', usage: 'Licensed for this project', url: '' } } as any;
const fontActions = (patch = {}) => ({ available: true, busy: null, problem: null, clearProblem: fn, has: () => true, failed: () => false, add: fn, relink: fn, remove: fn, ...patch }) as any;
const clip = { id: 'v1', mediaId: 'm1', start: 0, in: 10, len: 180, trackId: 'video-0', rate: 1, volume: 1, transition: 0 } as any;
const timeline = { ...emptyTimeline(), media: { m1: { id: 'm1', kind: 'video', name: 'Take', frames: 360, hasAudio: true } }, video: [clip] } as any;
const plan = { fps: 30, ranges: [{ mediaId: 'm1', start: 0, end: 60, label: 'Opening line' }], removedPauses: 2, removedRetakes: 1, removedRepeats: 0, matchedLines: 3, missingLines: [4], droppedClips: 1, warnings: ['output_limit_reached'], warningDetails: [] } as any;
const sync = (patch: object) => ({ sheet: null, retryVisible: false, problem: null, imports: 0, canStart: true, copyAllowed: true, retryAllowed: true, dirty: false, restoreUnknown: false, revision: 4, live: () => true,
    observeHead: fn, closeVersions: fn, ...patch }) as any;
const history = (versions: object[]) => ({ request: async (path: string) => path.includes('/history') ? { versions, next_before: versions.length ? 2 : null } : { revision: 3, document: { schema_version: 3, project_id: 'project', timeline } } }) as any;
const api = { request: async () => ({}) } as any;

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockVoice = {}; mockExport = {}; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
async function press(label: string) {
    const button = root.container.queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function')[0];
    expect(button).toBeDefined(); await act(async () => button.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
}

type Place = { file: string; show(): ReactElement; then?(): Promise<void>; outside?: true };
const voice = (state: object) => ({ file: 'VoiceoverSheet.tsx', show: () => { mockVoice = state; return <VoiceoverSheet projectId="p" startFrame={0} fps={30} ready beginImport={fn} preparePicked={fn} insert={fn} onAdded={fn} onClose={fn} />; } });
const server = (state: object) => ({ file: 'ServerExportSheet.tsx', show: () => { mockExport = state; return <ServerExportSheet {...{ api, router: { push: fn }, now: () => 1, projectId: 'p', name: 'Cut', dirty: false, visible: true, onOpen: fn, onClose: fn, onFallback: fn,
    document: { project_id: 'p', schema_version: 3, timeline } } as any} />; } });
const packs = (then?: () => Promise<void>) => ({ file: 'AssetPackLibrarySheet.tsx', show: () => <AssetPackLibrarySheet visible playhead="00:12.4" onClose={fn} onAdd={fn} />, then });
const fonts = (patch = {}, list = [font], then?: () => Promise<void>) => ({ file: 'CustomFontLibrarySheet.tsx', then,
    show: () => <CustomFontLibrarySheet visible fonts={list} actions={fontActions(patch)} used={{ [family]: 1 }} selected={family} onUse={fn} onClose={fn} /> });
const saves = (patch: object) => ({ file: 'EditorSaveSheets.tsx', show: () => <EditorSaveSheets sync={sync(patch)} /> });
const versions = (patch: object, list: object[], then?: () => Promise<void>) => ({ file: 'EditorVersionsSheet.tsx', then,
    show: () => <EditorVersionsSheet sync={sync({ sheet: 'versions', ...patch })} api={history(list)} projectId="11111111-1111-4111-8111-111111111111" /> });
const cover = (text: string) => ({ file: 'EditorCoverSheet.tsx', show: () => <EditorCoverSheet initial={{ frame: 0, text, text_color: '#FFFFFF' }} frameStore={createFrameStore()} total={180} timeline={timeline} aspectRatio={16 / 9} api={api}
    localMediaUris={{}} onFrame={fn} onCancel={fn} onSave={fn} /> });
const result = (label: () => string) => ({ file: 'BestCutResult.tsx', then: async () => {
        await press(t('editorParity.reviewAiEdit'));
        if (label() === t('bestCut.before')) await press(label());
    },
    show: () => <BestCutResult onBack={fn} onUndo={fn} before={timeline} after={timeline} plan={plan} api={api} uris={{}} onOpen={fn} onCreateAnother={fn} captionsOmitted refunded={2} /> });
const places: Record<string, Place> = {
    'server export, choosing': server({ phase: 'quoted', quote: { credits: 17 }, files: [{ size: 2e6 }], message: problem }),
    'server export, files missing': server({ phase: 'error', blocked: [{ id: 'm', name: 'Take', reason: 'notOnPhone' }], needsCredits: true, unavailable: true }),
    'server export, sending files': server({ phase: 'uploading' }),
    'server export, ready': server({ phase: 'done', job: { phase: 'done', renderId: 'r' } }),
    'server export, refused': server({ phase: 'failed', job: { phase: 'failed', refunded: true } }),
    'separated sounds': { file: 'EditorStemSheet.tsx', show: () => <EditorStemSheet api={api} choice={{ jobId: 'j', name: 'Song' } as any} stems={['vocals', 'drums']} ready beginImport={() => ({ valid: () => true, end: fn }) as any} onAdd={fn} onClose={fn} />,
        then: () => press(t('editorAi.addStem', { stem: t('stem.vocals') })) },
    trim: { file: 'EditorTrimSheet.tsx', show: () => <EditorTrimSheet visible ripple="lane" timeline={timeline} selection={{ track: 'video', id: 'v1' }} playhead={30} onClose={fn} onApply={fn} canMove={() => true} onMove={fn} /> },
    'saved versions': versions({ problem, imports: 1, restoreUnknown: true }, [{ revision: 4, created_at: '2026-10-02T00:00:00Z', restored_from: 2 }, { revision: 3, created_at: '2026-10-01T00:00:00Z' }]),
    'one saved version': versions({}, [{ revision: 3, created_at: '2026-10-01T00:00:00Z' }], () => press(t('editorSave.versionRow', { value1: 3 }))),
    'saved versions, none yet': versions({ dirty: true }, []),
    'two edits at once': saves({ sheet: 'conflict', problem, imports: 1 }),
    'unsaved work found': saves({ sheet: 'recovery' }),
    'voiceover, start': voice({ message: problem }),
    'voiceover, recording': voice({ phase: 'recording' }),
    'voiceover, listen back': voice({ phase: 'review', take: 'file:///take.wav' }),
    'cover with words': cover('Summer'),
    'cover without words': cover(''),
    'fonts, one in use': fonts({ problem }),
    'fonts, file missing': fonts({ has: () => false }),
    'fonts, none yet': fonts({}, []),
    'fonts, adding one': fonts({}, [], async () => { await press(t('editorFont.add'));
        const address = root.container.queryAll(node => node.props.accessibilityLabel === t('editorFont.licence') && typeof node.props.onChangeText === 'function')[0]; await act(async () => address.props.onChangeText('not an address')); }),
    'asset packs': packs(),
    'asset packs, one file': packs(() => press(t('editorPack.review', { name: 'Blue Backdrop' }))),
    'asset packs, making one': packs(() => press(t('editorPack.create'))),
    'clean voice': { file: 'EditorCleanVoiceSheet.tsx', show: () => <EditorCleanVoiceSheet visible available clip={{ ...clip, audioProcessing: { noiseReduction: .5 } }} actions={{ patch: fn } as any} onClose={fn} /> },
    'clean voice, nothing selected': { file: 'EditorCleanVoiceSheet.tsx', show: () => <EditorCleanVoiceSheet visible available={false} clip={null} actions={{ patch: fn } as any} onClose={fn} /> },
    'editor tour': { file: 'EditorTour.tsx', show: () => <EditorTour onDone={fn} /> },
    'tool list': { file: 'SimpleEditorChrome.tsx', show: () => <SimpleEditorSheet title="Tools" describe onDescribe={fn} onClose={fn} rows={[{ id: 'a', icon: 'scissors', label: 'Split', hint: 'Cut the clip in two', onPress: fn }]} /> },
    'Best Cut openings': { file: 'OpeningComparison.tsx', show: () => <OpeningComparison api={api} uris={{}}
        first="First opening." second="Second opening." both={timeline} shorter={timeline} onClose={fn} onApply={fn} /> },
    'Best Cut result': result(() => t('editorParity.reviewAiEdit')),
    'Best Cut, before': result(() => t('bestCut.before')),
    // This one opens from the project list, so it follows the look of the phone and not the dark look of the editor.
    'Best Cut agreement': { file: 'BestCutConsent.tsx', outside: true, show: () => <BestCutConsent busy={false} onClose={fn} onConfirm={fn} /> },
};

describe.each(['light', 'dark'] as const)('with the phone in %s appearance', scheme => {
    test.each(Object.keys(places))('every word can be read: %s', async name => {
        mockScheme = scheme;
        const { show, then, outside } = places[name], element = show();
        await act(async () => root.render(outside ? element : <AppearanceContext value={{ ...getAppearance(), theme: 'dark' }}>{element}</AppearanceContext>));
        await then?.();
        const sheet = root.container.queryAll(node => node.type === 'RCTModalHostView' || node.type === 'Modal').at(-1); expect(sheet).toBeDefined();
        const words = textContrast(sheet, scheme);
        expect(words.length).toBeGreaterThan(2);
        expect(words.filter(item => item.ratio < 4.5).map(item => `${item.text} ${item.ratio.toFixed(2)}`)).toEqual([]);
    });
});

test('no editor sheet is left out of the reading test', () => {
    // Opened from the whole editor in editorDarkAppearance.test.tsx.
    const inTheEditor = ['BestCutSheet.tsx', 'EditorAiEditSheet.tsx', 'EditorCanvasSheet.tsx', 'EditorClipAudioSheet.tsx', 'EditorFiltersSheet.tsx', 'EditorPolishSheet.tsx', 'EditorSpeechCutSheet.tsx', 'EditorTour.tsx', 'FullEditorScreen.tsx', 'LocalExportSheet.tsx'];
    const files = (path: string): string[] => readdirSync(path, { withFileTypes: true }).flatMap(entry => { const file = join(path, entry.name); return entry.isDirectory() ? files(file) : entry.name.endsWith('.tsx') && /<Modal\b/.test(readFileSync(file, 'utf8')) ? [entry.name] : []; });
    expect(files(join(__dirname, '../src/components/editor')).sort()).toEqual([...new Set([...inTheEditor, ...Object.values(places).map(place => place.file)])].sort());
});

test('letterboxes the whole composition inside both dimensions', () => {
    expect(fittedCanvas(320, 180, '9:16')).toEqual({ width:101.25, height:180 });
    expect(fittedCanvas(320, 180, '16:9')).toEqual({ width:320, height:180 });
    expect(fittedCanvas(180, 320, '16:9')).toEqual({ width:180, height:101.25 });
});
