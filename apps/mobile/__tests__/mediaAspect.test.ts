import { mediaAspect } from '../src/lib/mediaAspect';
import { customCanvasParts } from '../src/lib/nativeEditorModel';

const video = (width: number, height: number) => ({ kind: 'video', width, height });

test.each([
    [720, 1280, '9:16'], [1080, 1920, '9:16'], [1920, 1080, '16:9'], [854, 480, '16:9'], [1024, 1024, '1:1'], [1080, 1350, '4:5'],
])('%s by %s footage gets the %s frame', (width, height, expected) => {
    expect(mediaAspect([video(width, height)])).toBe(expected);
});

test('an unusual shape gets a valid custom frame close to the footage', () => {
    for (const [width, height] of [[704, 1280], [1248, 720], [1109, 731]]) {
        const parts = customCanvasParts(mediaAspect([video(width, height)]));
        expect(parts).not.toBeNull();
        expect(Math.abs(parts!.width / parts!.height / (width / height) - 1)).toBeLessThan(0.005);
    }
});

test('the first clip with a known size decides, and no known size gives no shape', () => {
    expect(mediaAspect([video(0, 0), { kind: 'audio', width: 0, height: 0 }, video(720, 1280)])).toBe('9:16');
    expect(mediaAspect([video(0, 0)])).toBeNull();
});
