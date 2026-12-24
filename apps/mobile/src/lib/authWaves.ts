// The bold layered waves behind the heading on the sign-in and email screens. Each layer is one static shape, wider than
// the screen, hanging from the top of a band. Moving a layer sideways shows a different part of its curve, so sign-in and
// sign-up get different shapes from the same drawing and only transforms animate.
// The colours are one mint family, the same in light and dark mode: white words sit on them.
import { loginLook } from '../theme';

export interface WaveLayer {
    readonly name: 'back' | 'mid' | 'near' | 'front';
    readonly color: string;
    // The resting edge as a share of the band height, and how far the curve swings either side of it, in points.
    readonly base: number;
    readonly swing: number;
    // Where along its curve the layer starts, in radians.
    readonly phase: number;
    // Travel to the sign-up shape: sideways as a share of the screen width, and upwards in points.
    readonly drift: number;
    readonly lift: number;
}

// Back to front: the lowest edge is drawn first, so each layer in front leaves a stripe of the one behind showing.
export const WAVE_LAYERS: readonly WaveLayer[] = [
    { name: 'back', color: loginLook.waves.back, base: 0.9, swing: 18, phase: 0.4, drift: 0.5, lift: 0 },
    { name: 'mid', color: loginLook.waves.mid, base: 0.7, swing: 24, phase: 2.3, drift: 0.38, lift: 14 },
    { name: 'near', color: loginLook.waves.near, base: 0.5, swing: 24, phase: 4.1, drift: 0.6, lift: 22 },
    { name: 'front', color: loginLook.waves.front, base: 0.3, swing: 20, phase: 5.6, drift: 0.44, lift: 26 },
];
const BACK = WAVE_LAYERS[0];
// The splash is the back wave's colour, so the reveal ends on the same colour it started with.
export const WAVE_SPLASH_COLOR = BACK.color;
// The strip under the status bar keeps the front wave's colour while the page scrolls beneath it.
export const WAVE_TOP_COLOR = WAVE_LAYERS[WAVE_LAYERS.length - 1].color;
export const WAVE_INK = loginLook.waveInk;
export const WAVE_INK_MUTED = loginLook.waveInkMuted;
export const WAVE_MARK_ACCENT = loginLook.waveMark;

const EDGE_GAP = 8;
// Space to leave under the heading so the lowest wave edge finishes above whatever comes next.
export const WAVE_EDGE_ROOM = EDGE_GAP + BACK.swing * 2;
// The shortest band whose lowest wave still fits inside it without being cut off. It only applies to a heading that has
// not been measured yet or is shorter than any the screens have: a taller minimum hangs the wave over what follows.
export const WAVE_BAND_MIN = Math.ceil(BACK.swing / (1 - BACK.base));
const EDGE_STEP = 4;
const TURN = Math.PI * 2;
const FURTHEST_DRIFT = Math.max(...WAVE_LAYERS.map(layer => layer.drift));

// The band height that keeps every wave edge below the heading's last line, in both shapes.
export function waveBandHeight(headingBottom: number): number {
    return Math.max(WAVE_BAND_MIN, Math.ceil((headingBottom + EDGE_GAP + BACK.swing + BACK.lift) / BACK.base));
}

// Wide enough that the furthest-travelling layer still reaches the right edge of the screen.
export function waveCanvasWidth(width: number): number {
    return Math.ceil(width * (1 + FURTHEST_DRIFT));
}

// One full curve per screen width.
export function waveEdge(layer: WaveLayer, x: number, width: number, height: number): number {
    return height * layer.base + layer.swing * Math.sin((x / width) * TURN + layer.phase);
}

export function wavePath(layer: WaveLayer, width: number, height: number): string {
    const right = waveCanvasWidth(width);
    const edge: string[] = [];
    for (let x = 0; x < right; x += EDGE_STEP) edge.push(`L${x} ${waveEdge(layer, x, width, height).toFixed(1)}`);
    return `M0 0 ${edge.join(' ')} L${right} ${waveEdge(layer, right, width, height).toFixed(1)} L${right} 0 Z`;
}

export function waveTravel(layer: WaveLayer, width: number): { x: number; y: number } {
    return { x: -Math.round(width * layer.drift), y: -layer.lift };
}
