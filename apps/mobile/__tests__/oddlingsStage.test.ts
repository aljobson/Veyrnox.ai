// The live Oddling figure on the phone, painted by the real Skia engine (CanvasKit) from the pictures the website serves.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ODDLING_ARCHETYPES } from '../../../app/veyrnox/_lib/character.js';
import { STAGE_DIR, STAGE_LAYERS } from '../../../app/veyrnox/_lib/oddlingStageLayers.js';
import type { StageFocus, StageScene } from '../src/lib/oddlings/stageNative';

const mockBytes = jest.fn();
let mockApi: any;
jest.mock('../src/lib/oddlingsPortraitFile', () => ({ stageLayerBytes: (id: string) => mockBytes(id) }));
jest.mock('@shopify/react-native-skia', () => ({ ...require('@shopify/react-native-skia/lib/commonjs/skia/types'), get Skia() { return mockApi.Skia; } }));

const WIDTH = 220, HEIGHT = 330;
const layerFile = (id: string) => new Uint8Array(readFileSync(resolve(__dirname, `../../../public${STAGE_DIR}${id}.webp`)));
let prepareStage: (picks: Record<string, string>) => Promise<StageScene>;

beforeAll(async () => {
    const CanvasKitInit = require('canvaskit-wasm/bin/full/canvaskit');
    mockApi = require('@shopify/react-native-skia/lib/commonjs/mock').Mock(await CanvasKitInit({}));
    ({ prepareStage } = require('../src/lib/oddlings/stageNative'));
});
beforeEach(() => { mockBytes.mockReset().mockImplementation(async (id: string) => layerFile(id)); });

/** Draws the scene through the same camera as OddlingStage and returns its pixels (RGBA). */
function paint(scene: StageScene, focus: StageFocus = 'body'): Uint8Array {
    const surface = mockApi.Skia.Surface.Make(WIDTH, HEIGHT), canvas = surface.getCanvas(), [left, top, wide, high] = scene.frames[focus];
    const scale = Math.min(WIDTH / wide, HEIGHT / high);
    canvas.translate((WIDTH - wide * scale) / 2 - left * scale, (HEIGHT - high * scale) / 2 - top * scale);
    canvas.scale(scale, scale);
    canvas.drawPicture(scene.picture);
    surface.flush();
    const image = surface.makeImageSnapshot();
    if (process.env.ODDLING_STAGE_PNG) require('node:fs').writeFileSync(`${process.env.ODDLING_STAGE_PNG}-${shots++}.png`, image.encodeToBytes(mockApi.ImageFormat.PNG));
    return image.readPixels() as Uint8Array;
}
let shots = 0;
const opaque = (pixels: Uint8Array) => { let n = 0; for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 200) n++; return n / (pixels.length / 4); };
const differing = (a: Uint8Array, b: Uint8Array) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++; return n / (a.length / 4); };

test('every ready-made Oddling is painted whole', async () => {
    for (const { picks } of ODDLING_ARCHETYPES as { picks: Record<string, string> }[]) {
        const scene = await prepareStage(picks);
        expect(scene.missing).toBe(0);
        expect(opaque(paint(scene))).toBeGreaterThan(0.1);
    }
});

test('a pick changes what is on the screen, and the close-up fills it with the head', async () => {
    const plain = { character_type: 'Human' }, before = await prepareStage(plain), face = paint(before, 'face');
    const hair = await prepareStage({ ...plain, hair: 'Beehive', hair_color: 'Pink' });
    expect(hair.seen.has('hair') && hair.seen.has('hair_color')).toBe(true);
    expect(differing(face, paint(hair, 'face'))).toBeGreaterThan(0.1);
    expect(opaque(face)).toBeGreaterThan(opaque(paint(before)) * 1.5);
});

test('a picture that will not load is counted, and is asked for again on the next try', async () => {
    const picks = { character_type: 'Moth', wardrobe_style: 'Goth' }, lost = 'cloth/goth';
    expect(Object.hasOwn(STAGE_LAYERS, lost)).toBe(true);
    mockBytes.mockImplementation(async (id: string) => { if (id === lost) throw new Error('offline'); return layerFile(id); });
    expect((await prepareStage(picks)).missing).toBe(1);
    mockBytes.mockImplementation(async (id: string) => layerFile(id));
    expect((await prepareStage(picks)).missing).toBe(0);
});
