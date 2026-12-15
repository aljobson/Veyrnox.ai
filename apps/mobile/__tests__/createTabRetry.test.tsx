import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/(tabs)/create';
import { fetchCatalogCached, type CatalogModel } from '../src/lib/media';
import { type CacheMeta } from '../src/lib/cache';
import { t } from '../src/lib/i18n';

const mockPrompt: CatalogModel = { id: 'prompt-image', name: 'Prompt image', modality: 'text-to-image', credits: 2, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: jest.fn() }));
jest.mock('../src/lib/montage', () => ({ fetchAgentListing: async () => null }));
jest.mock('../src/lib/firstGoalStore', () => ({ readFirstGoal: async () => 'skipped', writeFirstGoal: async () => undefined, homeStartRecorded: () => false })); // the first-goal question is already answered
jest.mock('../src/auth/AuthProvider', () => { const api = {}; return { useAuth: () => ({ api }) }; }); // a stable client, so the first-goal effect runs once
jest.mock('../src/lib/firstGoalSync', () => ({ fetchRemoteFirstGoal: async () => ({ kind: 'unavailable' }), pushFirstGoal: jest.fn(async () => undefined) })); // the server is not asked here
// The form has its own tests; here it only says what the tab asked it to show.
jest.mock('../src/components/create/CreateForm', () => ({ CreateForm: ({ entry, host }: any) => {
    const { createElement: h } = require('react'); const { View } = require('react-native');
    return h(View, { testID: 'form', accessibilityValue: { text: JSON.stringify(entry) } }, host.question, host.below);
} }));

let root: Root;
const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
const buttons = () => root.container.queryAll(n => n.props.accessibilityRole === 'button');
const opened = () => { const form = root.container.queryAll(n => n.props.testID === 'form')[0]; return form && JSON.parse(form.props.accessibilityValue.text); };
const hasText = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); jest.mocked(fetchCatalogCached).mockReset(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('a failed catalog load shows the error with a Retry that opens the form', async () => {
    jest.mocked(fetchCatalogCached)
        .mockRejectedValueOnce(new Error('offline'))
        .mockImplementationOnce(async (onData?: (models: CatalogModel[], meta: CacheMeta) => void) => {
            const meta: CacheMeta = { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 };
            onData?.([mockPrompt], meta);
            return { value: [mockPrompt], meta };
        });
    await act(async () => root.render(<Create />));
    expect(hasText(t('create.loadError'))).toBe(true);
    const retry = buttons().find(n => n.props.accessibilityLabel === t('recovery.retry'));
    expect(retry).toBeDefined();
    expect(opened()).toBeUndefined();
    // The other ways to start never wait for the model list.
    for (const way of ['label.Templates', 'beat.title', 'musicLicensed.entry', 'create.more'] as const) expect(buttons().find(n => n.props.accessibilityLabel === t(way))).toBeDefined();
    await act(async () => { retry!.props.onClick(event); });
    expect(fetchCatalogCached).toHaveBeenCalledTimes(2);
    expect(hasText(t('create.loadError'))).toBe(false);
    expect(opened()).toEqual({ modelId: mockPrompt.id });
});

test('a second failure keeps the error and the Retry', async () => {
    jest.mocked(fetchCatalogCached).mockRejectedValue(new Error('offline'));
    await act(async () => root.render(<Create />));
    await act(async () => { buttons().find(n => n.props.accessibilityLabel === t('recovery.retry'))!.props.onClick(event); });
    expect(fetchCatalogCached).toHaveBeenCalledTimes(2);
    expect(hasText(t('create.loadError'))).toBe(true);
    expect(buttons().find(n => n.props.accessibilityLabel === t('recovery.retry'))).toBeDefined();
});

test('with the first-run switch on, Create never asks the goal question again (ADR-0380 phase 4)', async () => {
    const previous = process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    const sync = jest.requireMock('../src/lib/firstGoalSync');
    const store = jest.requireMock('../src/lib/firstGoalStore');
    const remote = jest.spyOn(sync, 'fetchRemoteFirstGoal').mockResolvedValue({ kind: 'none' });
    const write = jest.spyOn(store, 'writeFirstGoal');
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    try {
        jest.mocked(fetchCatalogCached).mockImplementation(async (onData?: (models: CatalogModel[], meta: CacheMeta) => void) => {
            const meta: CacheMeta = { fromCache: false, stale: false, savedAt: Date.now(), ageMs: 0 };
            onData?.([mockPrompt], meta);
            return { value: [mockPrompt], meta };
        });
        await act(async () => root.render(<Create />));
        expect(hasText(t('create.firstGoal.title'))).toBe(false);
        expect(opened()).toEqual({ modelId: mockPrompt.id });
        expect(remote).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
    } finally { process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = previous; remote.mockRestore(); write.mockRestore(); }
});
