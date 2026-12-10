import { act } from 'react';
import { createRoot } from 'test-renderer';
import { ExploreTemplateGrid } from '../src/components/home/ExploreTemplateGrid';
const mockCard = jest.fn();
jest.mock('expo-router', () => ({ useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('react-native', () => ({ View: 'View', AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) } }));
jest.mock('../src/components/home/PresetCard', () => ({ PresetCard: (props: any) => { mockCard(props); return null; } }));
jest.mock('../src/components/templates/AudioTemplateCard', () => ({ AudioTemplateCard: () => null }));
jest.mock('../src/components/ui', () => ({ themedStyles: () => () => ({}), useThemedStyles: () => ({}) }));
jest.mock('../src/lib/templateSwap/prices', () => ({ useSwapPrices: () => ({}), withSwapOffer: (preset: any) => ({ preset, credits: null }) }));
jest.mock('../src/lib/exploreTemplates', () => ({ packFullRows: (shown: any[]) => shown, isDirectTemplate: () => false, priceOfDirect: () => '' }));
jest.mock('../src/lib/presets', () => ({ presetPrice: () => '' }));
jest.mock('../src/lib/catalogPages', () => ({ priceLines: () => [] }));
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockCard.mockClear(); });
const tiles = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, previewUrl: `https://x/${i}.mp4` })) as any[];
const last = (id: string) => mockCard.mock.calls.map(c => c[0]).filter(p => p.preset.id === id).pop();
test('a tile past the autoplay cap starts when its play button is tapped, and the first tiles can still be paused', async () => {
    const root = createRoot();
    try {
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles} audio={[]} models={new Map()} onOpen={() => undefined} />));
        expect(last('t0').playing).toBe(true);
        expect(last('t9').playing).toBe(false);
        await act(async () => last('t9').onPlay());
        expect(last('t9').playing).toBe(true);
        await act(async () => last('t0').onPlay());
        expect(last('t0').playing).toBe(false);
    } finally { await act(async () => root.unmount()); }
});
test('a tile the user started goes back to its default when the list changes', async () => {
    const root = createRoot(); const grid = (shown: any[]) => <ExploreTemplateGrid shown={shown} audio={[]} models={new Map()} onOpen={() => undefined} />;
    try {
        await act(async () => root.render(grid(tiles)));
        await act(async () => last('t9').onPlay());
        expect(last('t9').playing).toBe(true);
        await act(async () => root.render(grid([tiles[9], ...tiles.slice(0, 9)])));
        expect(last('t9').playing).toBe(true);
        expect(last('t0').playing).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
