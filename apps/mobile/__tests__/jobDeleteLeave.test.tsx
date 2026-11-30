import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import JobScreen from '../src/app/(app)/job/[id]';
import { mediaApi, waitForJob } from '../src/lib/media';
import { editsUsing } from '../src/lib/editsUsing';
import { deleteCreation } from '../src/lib/deleteCreation';

const mockApi = { request: jest.fn(async () => ({ cancellable: false })) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: () => null, useLocalSearchParams: () => ({ id: 'job' }), useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('../src/components/JobProvenance', () => ({ JobProvenance: () => null }));
jest.mock('../src/components/StemList', () => ({ StemList: () => null }));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: () => null }));
jest.mock('../src/components/FacelessSoundCard', () => ({ FacelessSoundCard: () => null }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../src/components/HoldToConfirmButton', () => ({ HoldToConfirmButton: (props: any) => jest.requireActual('react').createElement('mock-hold', props) }));
jest.mock('../src/lib/output', () => ({ saveOutput: jest.fn(), shareOutput: jest.fn() }));
jest.mock('../src/lib/media', () => ({ mediaApi: jest.fn(), waitForJob: jest.fn() }));
jest.mock('../src/lib/celebrate', () => ({ ...jest.requireActual('../src/lib/celebrate'), celebrateOutput: jest.fn(), afterCelebration: jest.fn() }));
jest.mock('../src/lib/storeReview', () => ({ loadReviewAsk: async () => null }));
jest.mock('../src/lib/editsUsing', () => ({ editsUsing: jest.fn(), deleteConfirmMessage: () => '' }));
jest.mock('../src/lib/deleteCreation', () => ({ ...jest.requireActual('../src/lib/deleteCreation'), deleteCreation: jest.fn(async () => {}) }));

let root: Root, mounted: boolean;
const hold = () => root.container.queryAll(n => n.type === 'mock-hold')[0];
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks();
    const getJob = jest.fn(async () => ({ state: 'succeeded', model_id: 'model' }));
    const getAsset = jest.fn(async () => ({ url: 'https://file', mime_type: 'image/png' }));
    jest.mocked(mediaApi).mockReturnValue({ getJob, getAsset } as unknown as ReturnType<typeof mediaApi>);
    jest.mocked(waitForJob).mockImplementation(async (_media, _id, onState) => { onState('succeeded'); return 'succeeded'; });
    root = createRoot(); mounted = true;
    await act(async () => root.render(<JobScreen />));
});
afterEach(async () => { if (mounted) await act(async () => root.unmount()); jest.useRealTimers(); });

test('a completed hold deletes when no edit uses the creation', async () => {
    jest.mocked(editsUsing).mockResolvedValue(0);
    await act(async () => hold().props.onConfirm());
    expect(deleteCreation).toHaveBeenCalledTimes(1);
});
test('leaving while the edits are being checked deletes nothing', async () => {
    let finish: (count: number) => void = () => {};
    jest.mocked(editsUsing).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await act(async () => hold().props.onConfirm());
    await act(async () => root.unmount()); mounted = false;
    await act(async () => finish(0));
    expect(deleteCreation).not.toHaveBeenCalled();
});
