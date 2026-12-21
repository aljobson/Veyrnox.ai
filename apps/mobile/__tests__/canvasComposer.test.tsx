import { act, useState } from 'react';
import { createRoot } from 'test-renderer';
import { Composer } from '../src/components/canvas/Composer';
import type { Tile } from '../src/lib/canvasV2';
const mockPost = jest.fn();
const mockModel = (id: string, credits: number) => ({
    id,
    name: id,
    credits,
    gated: false,
    durations: [5],
    modality: 'text-to-video',
    capabilities: { presentation: { fixedDurationLabel: id.startsWith('veo') ? '8s' : '5s' }, inputs: { prompt: {} } },
});
jest.mock('../src/lib/media', () => ({
    ...jest.requireActual('../src/lib/media'),
    fetchAllCatalog: async () => [mockModel('wan-2.5-kie', 23), mockModel('veo-3.1-lite-kie', 45)],
    mediaApi: () => ({ createGeneration: mockPost }),
}));
jest.mock('../src/components/canvas/Preview', () => ({ Preview: () => null }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/lib/appCache', () => ({ ...jest.requireActual('../src/lib/appCache'), getCacheUser: () => 'tester' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'same-request' }));
jest.mock('../src/components/OfflineBanner', () => ({ useIsOffline: () => false }));
const noop = () => {};
function Fixture() {
    const [node, set] = useState<Tile>({ title: 'Test', id: 'test', type: 'video', x: 0, y: 0, body: 'Forest' });
    return (
        <Composer
            node={node}
            inputs={[]}
            balance={100}
            patch={async (p) => set((v) => ({ ...v, ...p }))}
            close={noop}
            lock={noop}
            unlink={noop}
        />
    );
}
it('opens on Fast, switches the live total without spending, and sends just once on double tap', async () => {
    const root = createRoot();
    const button = (label: string) =>
        root.container.queryAll((n) => n.props.accessibilityLabel === label && !!n.props.onClick)[0];
    const event = { nativeEvent: {}, target: 1, currentTarget: 1 };
    await act(async () => root.render(<Fixture />));
    expect(root.container.queryAll(n => /veo-3.1-lite-kie · 8 s · 45 credits/.test(n.props.accessibilityLabel ?? '')).length).toBeGreaterThan(0);
    expect(button('Create · 45 credits')).toBeDefined();
    await act(async () => button('Switch to wan-2.5-kie · 5 s · 23 credits').props.onClick(event));
    expect(mockPost).not.toHaveBeenCalled();
    mockPost.mockResolvedValue({ job_id: 'one-job' });
    const submit = button('Create · 23 credits').props.onClick;
    await act(async () => {
        submit(event);
        submit(event);
    });
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0][0].durationSeconds).toBe(5);
    expect(mockPost).toHaveBeenCalledWith(
        expect.objectContaining({
            confirmedCredits: 23,
            maxCharge: 23,
            idempotencyKey: 'same-request',
            modelId: 'wan-2.5-kie',
        }),
    );
    await act(async () => root.unmount());
});
