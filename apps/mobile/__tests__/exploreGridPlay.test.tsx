import { act } from 'react';
import { createRoot } from 'test-renderer';
import { ExploreTemplateGrid } from '../src/components/home/ExploreTemplateGrid';
import { createRowsOnScreen } from '../src/lib/useRowsOnScreen';
let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced }));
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
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockCard.mockClear(); mockReduced = false; });
const tiles = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, previewUrl: `https://x/${i}.mp4` })) as any[];
const layout = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 100, height } } }) as any;
// A screen tall enough for every tile unless a test makes it shorter: two tiles to a line, 100 high.
function screenOf(height = 5000) {
    const rows = createRowsOnScreen();
    rows.setFocused(true); rows.setActive(true); rows.scroll.onLayout(layout(0, height));
    return rows;
}
async function measure(rows: ReturnType<typeof screenOf>, root: any) {
    await act(async () => root.container.queryAll((n: any) => n.type === 'View' && typeof n.props.onLayout === 'function')[0].props.onLayout(layout(0, 500)));
    await act(async () => tiles.forEach((tile, i) => last(tile.id).onLayout(layout(Math.floor(i / 2) * 100, 100))));
    return rows;
}
const last = (id: string) => mockCard.mock.calls.map(c => c[0]).filter(p => p.preset.id === id).pop();
test('a tile past the autoplay cap starts when its play button is tapped, and the first tiles can still be paused', async () => {
    const root = createRoot();
    try {
        const rows = screenOf();
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles} audio={[]} models={new Map()} onScreen={rows} onOpen={() => undefined} />));
        await measure(rows, root);
        expect(last('t0').playing).toBe(true);
        expect(last('t9').playing).toBe(false);
        await act(async () => last('t9').onPlay());
        expect(last('t9').playing).toBe(true);
        await act(async () => last('t0').onPlay());
        expect(last('t0').playing).toBe(false);
    } finally { await act(async () => root.unmount()); }
});
test('a tile the user started goes back to its default when the list changes', async () => {
    const root = createRoot(), rows = screenOf(); const grid = (shown: any[]) => <ExploreTemplateGrid shown={shown} audio={[]} models={new Map()} onScreen={rows} onOpen={() => undefined} />;
    try {
        await act(async () => root.render(grid(tiles)));
        await measure(rows, root);
        await act(async () => last('t9').onPlay());
        expect(last('t9').playing).toBe(true);
        await act(async () => root.render(grid([tiles[9], ...tiles.slice(0, 9)])));
        expect(last('t9').playing).toBe(true);
        expect(last('t0').playing).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
test('tiles that are scrolled past stop playing, and start again when they come back', async () => {
    const root = createRoot(), rows = screenOf(200);
    try {
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles} audio={[]} models={new Map()} onScreen={rows} onOpen={() => undefined} />));
        await measure(rows, root);
        const playing = () => tiles.filter(tile => last(tile.id).playing).map(tile => tile.id);
        expect(playing()).toEqual(['t0', 't1', 't2', 't3']);
        await act(async () => rows.scroll.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 200 } } } as any));
        expect(playing()).toEqual(['t4', 't5', 't6', 't7']);
        await act(async () => rows.scroll.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 0 } } } as any));
        expect(playing()).toEqual(['t0', 't1', 't2', 't3']);
    } finally { await act(async () => root.unmount()); }
});
test('pictures far below the screen are not loaded yet', async () => {
    const root = createRoot(), rows = screenOf(100);
    try {
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles} audio={[]} models={new Map()} onScreen={rows} onOpen={() => undefined} />));
        await measure(rows, root);
        expect(last('t0').posterShown).toBe(true);
        expect(last('t9').posterShown).toBe(false);
        await act(async () => rows.scroll.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 300 } } } as any));
        expect(last('t9').posterShown).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
test('with Reduce Motion on nothing starts by itself, and a tap still plays one', async () => {
    mockReduced = true;
    const root = createRoot(), rows = screenOf();
    try {
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles} audio={[]} models={new Map()} onScreen={rows} onOpen={() => undefined} />));
        await measure(rows, root);
        expect(tiles.some(tile => last(tile.id).playing)).toBe(false);
        await act(async () => last('t0').onPlay());
        expect(last('t0').playing).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
test('a redraw with the same list draws no card again', async () => {
    const root = createRoot(), rows = screenOf(), audio: any[] = [], models = new Map(), onOpen = () => undefined;
    const grid = () => <ExploreTemplateGrid shown={tiles} audio={audio} models={models} onScreen={rows} onOpen={onOpen} />;
    try {
        await act(async () => root.render(grid()));
        await measure(rows, root);
        mockCard.mockClear();
        await act(async () => root.render(grid()));
        expect(mockCard).not.toHaveBeenCalled();
        await act(async () => root.render(<ExploreTemplateGrid shown={tiles.slice(0, 9)} audio={audio} models={models} onScreen={rows} onOpen={onOpen} />));
        expect(mockCard).not.toHaveBeenCalled();
    } finally { await act(async () => root.unmount()); }
});
