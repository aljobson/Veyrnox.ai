import { act } from 'react';
import { createRoot } from 'test-renderer';
import { SwapRow } from '../src/components/home/SwapRow';
import { swapRowPoster } from '../src/lib/templateSwap/row';
let mockCards: any[] = [];
const mockPush = jest.fn();
jest.mock('../src/lib/templateSwap/row', () => ({ ...jest.requireActual('../src/lib/templateSwap/row'), useSwapRow: () => mockCards }));
const mockLayer = jest.fn();
const mockPlay = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
let mockReduced = false;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced }));
const onLayout = jest.fn();
jest.mock('react-native', () => ({ Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View' }));
jest.mock('../src/components/templates/TemplatePreviewControls', () => ({ TemplateVideoLayer: (props: { url: string }) => { mockLayer(props); return null; }, TemplatePlayButton: (props: any) => { mockPlay(props); return null; } }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('../src/lib/i18n', () => ({ t: (key: string, v?: any) => `${key}${v?.credits ? ':' + v.credits : ''}` }));
jest.mock('../src/components/ui', () => ({ Text: 'Text' }));
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; mockPush.mockClear(); mockReduced = false; });
const card = { id: 'basketball-3', name: 'BASKETBALL 3', poster: '/showcase/viral-basketball-3.jpg', aspectRatio: '406 / 720', credits: 47 };
test('nothing renders while the row is empty (switch off or phone build without swap)', async () => {
    mockCards = []; const root = createRoot();
    try { await act(async () => root.render(<SwapRow moving onLayout={onLayout} />)); expect(root.container.queryAll(n => n.props.source)).toHaveLength(0); expect(root.container.queryAll(n => typeof n.props.children === 'string')).toHaveLength(0); }
    finally { await act(async () => root.unmount()); }
});
test('cards show the poster from the API origin, a title-cased name and the price, and open templates/[id]', async () => {
    mockCards = [card]; const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        const image = root.container.queryAll(n => n.props.source?.uri?.endsWith('/showcase/viral-basketball-3.jpg'))[0];
        expect(image.props.source.uri).toBe(swapRowPoster(card.poster));
        const strings = root.container.queryAll(n => typeof n.props.children === 'string').map(n => n.props.children);
        expect(strings).toEqual(expect.arrayContaining(['presets.swap.title', 'Basketball 3', 'presets.swap.price:47']));
        const button = root.container.queryAll(n => typeof n.props.onPress === 'function')[0];
        await act(async () => button.props.onPress());
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/templates/[id]', params: { id: 'basketball-3' } });
    } finally { await act(async () => root.unmount()); }
});
test('a card with its own video plays it without a presets entry', async () => {
    mockCards = [{ ...card, video: '/showcase/viral-basketball-3.mp4' }]; mockLayer.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockLayer).toHaveBeenCalledWith(expect.objectContaining({ url: expect.stringMatching(/\/showcase\/viral-basketball-3\.mp4$/) }));
    } finally { await act(async () => root.unmount()); }
});
test('the first cards play their preview by themselves; a card with no preview keeps the poster', async () => {
    mockCards = [card, { ...card, id: 'no-preview' }]; mockLayer.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} previews={new Map([['basketball-3', 'https://x/p.mp4']])} />));
        expect(mockLayer).toHaveBeenCalledTimes(1);
        expect(mockLayer).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://x/p.mp4' }));
    } finally { await act(async () => root.unmount()); }
});
test('every card with a clip has a play button: it starts a card past the first four and pauses one that autoplays', async () => {
    mockCards = Array.from({ length: 6 }, (_, i) => ({ ...card, id: `c${i}`, video: `/showcase/c${i}.mp4` })); mockLayer.mockClear(); mockPlay.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockLayer).toHaveBeenCalledTimes(4);
        expect(mockPlay).toHaveBeenCalledTimes(6);
        const lastPlay = () => mockPlay.mock.calls.map(c => c[0]);
        await act(async () => lastPlay()[5].onPress());
        expect(mockLayer.mock.calls.some(c => String(c[0].url).endsWith('/showcase/c5.mp4'))).toBe(true);
    } finally { await act(async () => root.unmount()); }
});
test('a card whose clip failed to load loses its play button', async () => {
    mockCards = [{ ...card, video: '/showcase/c0.mp4' }]; mockLayer.mockClear(); mockPlay.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockPlay).toHaveBeenCalled();
        await act(async () => mockLayer.mock.calls[0][0].onFail());
        mockPlay.mockClear(); await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockPlay).not.toHaveBeenCalled();
    } finally { await act(async () => root.unmount()); }
});
test('a row that is off screen plays nothing and keeps its play buttons', async () => {
    mockCards = [{ ...card, video: '/showcase/c0.mp4' }]; mockLayer.mockClear(); mockPlay.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving={false} onLayout={onLayout} />));
        expect(mockLayer).not.toHaveBeenCalled();
        expect(mockPlay).toHaveBeenCalled();
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockLayer).toHaveBeenCalled();
    } finally { await act(async () => root.unmount()); }
});
test('with Reduce Motion on no card starts by itself, and a tap still plays one', async () => {
    mockReduced = true; mockCards = [{ ...card, video: '/showcase/c0.mp4' }]; mockLayer.mockClear(); mockPlay.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockLayer).not.toHaveBeenCalled();
        await act(async () => mockPlay.mock.calls.at(-1)[0].onPress());
        expect(mockLayer).toHaveBeenCalled();
    } finally { await act(async () => root.unmount()); }
});
test('turning Reduce Motion on does not start a card that was paused', async () => {
    mockCards = [{ ...card, video: '/showcase/c0.mp4' }]; mockLayer.mockClear(); mockPlay.mockClear(); const root = createRoot();
    try {
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        await act(async () => mockPlay.mock.calls.at(-1)[0].onPress());
        expect(mockPlay.mock.calls.at(-1)[0].playing).toBe(false);
        mockReduced = true;
        await act(async () => root.render(<SwapRow moving onLayout={onLayout} />));
        expect(mockPlay.mock.calls.at(-1)[0].playing).toBe(false);
    } finally { await act(async () => root.unmount()); }
});
