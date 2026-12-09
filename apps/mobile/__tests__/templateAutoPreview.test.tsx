import { act } from 'react';
import { createRoot } from 'test-renderer';
import { TemplateAutoPreview } from '../src/components/templates/TemplateAutoPreview';

const mockLayer = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({
    TemplateVideoLayer: (props: { url: string; onFail(): void }) => { mockLayer(props); return null; },
    TemplatePlayButton: () => null,
}));
jest.mock('../src/components/InlineMedia', () => ({ InlineMedia: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));

test('the template page starts its preview by itself, with no tap', async () => {
    mockLayer.mockClear();
    const root = createRoot();
    await act(async () => root.render(<TemplateAutoPreview url="https://x/p.mp4" posterUrl="https://x/p.webp" title="T" aspectRatio={0.5625} />));
    expect(mockLayer).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://x/p.mp4' }));
});

test('a preview that cannot load does not crash the page', async () => {
    mockLayer.mockClear();
    const root = createRoot();
    await act(async () => root.render(<TemplateAutoPreview url="https://x/p.mp4" posterUrl={null} title="T" aspectRatio={1} />));
    const props = mockLayer.mock.calls[0][0] as { onFail(): void };
    await act(async () => props.onFail());
});
