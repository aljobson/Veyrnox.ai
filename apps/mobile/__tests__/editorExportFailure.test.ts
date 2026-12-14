import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EDITOR_EXPORT_REASONS, editorExportCode, editorExportFailureDetail } from '../src/lib/editorExportFailure';

const native = (name: string) => readFileSync(resolve(__dirname, '../modules/editor-media/ios', name), 'utf8');

test('a known reason is kept with its step and frame', () => {
    expect(editorExportFailureDetail('picture', { code: 'corrupt-media', reason: 'compositor-filter-failed' }, 0))
        .toEqual({ stage: 'picture', code: 'corrupt-media', reason: 'compositor-filter-failed', frame: 0 });
    expect(editorExportCode(editorExportFailureDetail('picture', { code: 'corrupt-media', reason: 'compositor-filter-failed' }, 0)))
        .toBe('picture, compositor-filter-failed, frame 0');
});

test('without a reason the line shows the general code, and an Apple error adds its number only', () => {
    expect(editorExportCode(editorExportFailureDetail('finish', { code: 'disk-full' }))).toBe('finish, disk-full');
    expect(editorExportCode(editorExportFailureDetail('sound', { code: 'corrupt-media', reason: 'audio-reader-ended-early', errorNumber: -11800 })))
        .toBe('sound, audio-reader-ended-early, error -11800');
});

test.each([
    '/var/mobile/Containers/Data/holiday.mov', 'file:///private/holiday.mov', 'holiday.mov', 'holiday', 'My birthday title',
    '11111111-1111-4111-8111-111111111111', 'person-at-example-test', '', false, null, { path: 'holiday' },
])('a value outside the list is never shown: %p', value => {
    const detail = editorExportFailureDetail('sound', { code: value, reason: value === '' || value === null ? 'holiday' : value, errorNumber: value }, 3);
    expect(detail).toEqual({ stage: 'sound', code: 'unknown', reason: 'unknown', frame: 3 });
    expect(editorExportCode(detail)).toBe('sound, unknown, frame 3');
});

test('an unlisted reason keeps the general code beside unknown', () => {
    expect(editorExportCode(editorExportFailureDetail('write', { code: 'write-failed', reason: 'holiday' }))).toBe('write, write-failed, unknown');
});

test.each([1.5, Number.NaN, Infinity, 2 ** 40, '-11800'])('only a whole 32-bit error number is kept: %p', errorNumber => {
    expect(editorExportFailureDetail('sound', { code: 'corrupt-media', errorNumber })).not.toHaveProperty('errorNumber');
});

test('every reason the phone can give while exporting is on the list', () => {
    const module = native('VeyrnoxEditorMediaModule.swift');
    const compositor = module.slice(module.indexOf('enum EditorCompositor {'), module.indexOf('private struct MotionSample'));
    const sources = [compositor, ...['EditorAdvancedAudioMix.swift', 'EditorMp4Encoder.swift', 'EditorPcmDecoder.swift', 'EditorMediaPaths.swift'].map(native)].join('\n');
    const reasons = [...sources.matchAll(/EditorMediaFailure\.result\(\s*\.\w+,\s*"([^"]+)"/g)].map(match => match[1])
        .flatMap(reason => reason.includes('\\(stage)') ? ['video', 'audio'].map(stage => reason.replace('\\(stage)', stage)) : [reason]);
    expect(reasons.length).toBeGreaterThan(40);
    expect([...new Set(reasons)].filter(reason => !EDITOR_EXPORT_REASONS.has(reason))).toEqual([]);
});

test('the picture step passes its own reason on instead of one shared answer', () => {
    const module = native('VeyrnoxEditorMediaModule.swift');
    const draw = module.slice(module.indexOf('private static func draw(plan:'), module.indexOf('private static func subjectCompositeOrder'));
    expect(draw).not.toContain('catch { return false }');
    expect(draw).not.toContain('compositor-source-unavailable');
    expect(draw).toContain('"compositor-context-failed"');
    const sound = native('EditorAdvancedAudioMix.swift');
    const decode = sound.slice(sound.indexOf('private static func decode('), sound.indexOf('private static func render('));
    expect(decode).toMatch(/startReading\(\)[^\n]*\n?[^\n]*"audio-reader-start-failed"/);
    expect(decode).toContain('"audio-reader-ended-early"');
    expect(decode).not.toMatch(/result\(\.corruptMedia\)/);
});
