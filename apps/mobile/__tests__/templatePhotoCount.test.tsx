import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { fetchCatalog, type CatalogModel } from '../src/lib/media';
import { stageCreativeSourceHandoff } from '../src/lib/creativeSourceHandoff';
import { t } from '../src/lib/i18n';
import { motionOffer, motionShotHref, motionShots } from '../src/lib/motionTemplates';
import { studioProjectById } from '../src/lib/studioProjects';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { isCreateButton } from './fixtures/createButton';

jest.setTimeout(20000);

// A template that needs two photos is not made, or charged, with one. The website asks for both too (StudioPortrait.js).
let mockParams: Record<string, string>;
const mockRequest = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); }, Stack: { Screen: () => null }, useRouter: () => ({ replace: jest.fn(), push: jest.fn(), setParams: jest.fn() }), useLocalSearchParams: () => mockParams }));
let mockKeys = 0;
jest.mock('expo-crypto', () => ({ ...jest.requireActual('expo-crypto'), randomUUID: () => `key-${++mockKeys}` }));
jest.mock('../src/auth/AuthProvider', () => { const api = { request: (...args: unknown[]) => mockRequest(...args) }; const task = { user: 'A', current: () => true }; return { useAuth: () => ({ generation: 1, beginSessionTask: () => task, api }) }; });
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 1000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({ connectDraftAccount: jest.fn(), restoreSignupDraft: jest.fn().mockResolvedValue(null), loadDraft: jest.fn().mockResolvedValue(null), saveDraft: jest.fn().mockResolvedValue(undefined), clearDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => {}, hasAgreed: async () => true } }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const model: CatalogModel = { id: 'nano-banana-pro-edit-grsai', name: 'Edit', modality: 'image-to-image', credits: 12, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 20000 }, aspect_ratio: { values: ['auto', '1:1', '9:16', '4:5', '3:4', '16:9'] } }, media: { image: { required: true, maxFiles: 8 } } } };
let root: Root;
const createButton = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && typeof n.props.onClick === 'function' && isCreateButton(n.props.accessibilityLabel))[0];
const paid = () => mockRequest.mock.calls.filter(([path, init]) => path === '/api/v1/generations' && init?.method === 'POST');
const text = () => JSON.stringify(root.container.queryAll(n => n.children.some(c => typeof c === 'string')).map(n => n.children.join('')));
const picture = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
async function openWith(id: string, photos: number) {
    const item = studioProjectById(id)!;
    const references = Array.from({ length: photos }, (_, n) => ({ slot: 'image' as const, origin: 'asset' as const, asset_id: picture(n + 1) }));
    const sourceHandoff = stageCreativeSourceHandoff({ recipe: 'attach', modelId: model.id, uploaded: {}, fromLibrary: {}, references });
    mockParams = { ...motionShotHref(item, motionShots(item, '')[0], motionOffer(item, [model])!, item.name).params, recipe: 'attach', sourceHandoff } as Record<string, string>;
    await act(async () => root.render(<Create />));
}
const press = () => act(async () => { createButton()?.props.onClick({ nativeEvent: {} }); });

beforeEach(async () => {
    resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('photo-owner', createCache(storage), storage, createMemoryStorage());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
    mockRequest.mockReset().mockImplementation(async (path: string, init?: { method?: string }) => path === '/api/v1/generations' && init?.method === 'POST' ? { job_id: 'job-1' } : {});
    jest.mocked(fetchCatalog).mockResolvedValue([model]);
});
afterEach(async () => { await act(async () => root.unmount()); });

test.each(['portrait:party-recast', 'brief:fitting'])('%s with one of its two photos says a photo is missing and sends nothing', async (id) => {
    await openWith(id, 1);
    expect(text()).toContain(t('app.create.readiness.source'));
    await press();
    expect(paid()).toHaveLength(0);
});

test.each([['portrait:party-recast', 2], ['brief:fitting', 2], ['portrait:ember-lounge', 1]] as const)('%s is made once its %s photo(s) are there', async (id, photos) => {
    await openWith(id, photos);
    await press();
    expect(paid()).toHaveLength(1);
    const body = JSON.parse(paid()[0][1].body);
    expect(body.references).toHaveLength(photos);
    // 'auto' (Party Recast) follows the person's own photo and is sent as it is.
    expect(body.inputs.aspect_ratio).toBe(studioProjectById(id)!.ratio);
});
