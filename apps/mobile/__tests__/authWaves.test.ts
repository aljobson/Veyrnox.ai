import {
    WAVE_BAND_MIN, WAVE_EDGE_ROOM, WAVE_INK, WAVE_INK_MUTED, WAVE_LAYERS, WAVE_SPLASH_COLOR, WAVE_TOP_COLOR,
    waveBandHeight, waveCanvasWidth, waveEdge, wavePath, waveTravel,
} from '../src/lib/authWaves';
import { accentPairs } from '../src/theme';

const WIDTH = 402;
// From a one-line heading under a Back button, the shortest the screens have, up to one at the largest text size.
const HEADINGS = [150, 176, 236, 410, 700];
const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const lum = (c: number[]) => c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (Math.max(lum(channels(a)), lum(channels(b))) + 0.05) / (Math.min(lum(channels(a)), lum(channels(b))) + 0.05);
const across = (run: (x: number) => void) => { for (let x = 0; x <= waveCanvasWidth(WIDTH); x += 3) run(x); };

test('each wave is one closed shape hanging from the top of the band', () => {
    for (const layer of WAVE_LAYERS) {
        const path = wavePath(layer, WIDTH, WAVE_BAND_MIN);
        expect(path.startsWith('M0 0')).toBe(true);
        expect(path.endsWith('Z')).toBe(true);
        expect(path).toContain(`L${waveCanvasWidth(WIDTH)} 0`);
    }
});

test('no wave edge leaves the band', () => {
    for (const bottom of HEADINGS) {
        const height = waveBandHeight(bottom);
        for (const layer of WAVE_LAYERS) across(x => {
            expect(waveEdge(layer, x, WIDTH, height)).toBeGreaterThan(0);
            expect(waveEdge(layer, x, WIDTH, height)).toBeLessThanOrEqual(height);
        });
    }
});

test('the band always covers the whole heading, on the sign-in shape and the sign-up shape', () => {
    const back = WAVE_LAYERS[0];
    for (const bottom of HEADINGS) {
        const height = waveBandHeight(bottom);
        across(x => expect(waveEdge(back, x, WIDTH, height) + waveTravel(back, WIDTH).y).toBeGreaterThan(bottom));
    }
});

test('the lowest wave edge finishes inside the room left under the heading', () => {
    const back = WAVE_LAYERS[0];
    // A band taller than its heading needs would hang over what comes next.
    for (const bottom of HEADINGS) {
        const height = waveBandHeight(bottom);
        across(x => expect(waveEdge(back, x, WIDTH, height)).toBeLessThanOrEqual(bottom + WAVE_EDGE_ROOM + 1));
    }
});

test('the waves still cover the full screen width after travelling to the sign-up shape', () => {
    for (const layer of WAVE_LAYERS) {
        const { x } = waveTravel(layer, WIDTH);
        expect(x).toBeLessThanOrEqual(0);
        expect(waveCanvasWidth(WIDTH) + x).toBeGreaterThanOrEqual(WIDTH);
    }
});

test('sign-up shows a different curve from sign-in on every layer', () => {
    for (const layer of WAVE_LAYERS) {
        const { x, y } = waveTravel(layer, WIDTH);
        const moved = [0, WIDTH / 2, WIDTH].map(at => Math.abs(waveEdge(layer, at - x, WIDTH, WAVE_BAND_MIN) + y - waveEdge(layer, at, WIDTH, WAVE_BAND_MIN)));
        expect(Math.max(...moved)).toBeGreaterThan(8);
    }
});

test('layers sit back to front from the lowest edge to the highest, each in its own colour', () => {
    const rest = WAVE_LAYERS.map(layer => layer.base);
    expect(rest).toEqual([...rest].sort((a, b) => b - a));
    expect(new Set(WAVE_LAYERS.map(layer => layer.color)).size).toBe(WAVE_LAYERS.length);
});

test('every wave is a shade of the brand mint, so the header reads as one colour', () => {
    const hue = (hex: string) => {
        const [r, g, b] = channels(hex);
        const max = Math.max(r, g, b), span = max - Math.min(r, g, b);
        return 60 * (max === r ? ((g - b) / span + 6) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4);
    };
    const brand = hue(accentPairs.mint.light[0]);
    for (const layer of WAVE_LAYERS) expect(Math.abs(hue(layer.color) - brand)).toBeLessThanOrEqual(6);
});

test('white and muted words reach 4.5:1 on every wave', () => {
    for (const layer of WAVE_LAYERS) for (const ink of [WAVE_INK, WAVE_INK_MUTED]) expect(contrast(ink, layer.color)).toBeGreaterThanOrEqual(4.5);
});

test('the splash and the status strip take their colours from the waves', () => {
    expect(WAVE_SPLASH_COLOR).toBe(WAVE_LAYERS[0].color);
    expect(WAVE_TOP_COLOR).toBe(WAVE_LAYERS[WAVE_LAYERS.length - 1].color);
});
