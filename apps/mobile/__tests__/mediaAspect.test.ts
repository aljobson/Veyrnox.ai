import { mediaAspect } from '../src/lib/mediaAspect';
import { customCanvasParts } from '../src/lib/nativeEditorModel';

test.each([
    [720, 1280, '9:16'], [1080, 1920, '9:16'], [1920, 1080, '16:9'], [854, 480, '16:9'], [1024, 1024, '1:1'], [1080, 1350, '4:5'],
])('%s by %s footage gets the %s frame', (width, height, expected) => {
    expect(mediaAspect({ width, height })).toBe(expected);
});

test('an unusual shape gets a valid custom frame close to the footage', () => {
    for (const [width, height] of [[704, 1280], [1248, 720], [1109, 731]]) {
        const parts = customCanvasParts(mediaAspect({ width, height }));
        expect(parts).not.toBeNull();
        expect(Math.abs(parts!.width / parts!.height / (width / height) - 1)).toBeLessThan(0.005);
    }
});

test('an unknown size gives no shape', () => {
    expect(mediaAspect({ width: 0, height: 0 })).toBeNull();
});
