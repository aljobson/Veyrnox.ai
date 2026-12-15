import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { EDITOR_EXPORT_REASONS, EditorFrameError, editorExportCode, editorExportFailureDetail, editorExportMessage, editorExportUnasked } from '../src/lib/editorExportFailure';

const folder = resolve(__dirname, '../modules/editor-media/ios');
const native = (name: string) => readFileSync(resolve(folder, name), 'utf8');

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
    const sources = [...readdirSync(folder).filter(name => name.startsWith('EditorCompositor')), 'EditorAdvancedAudioMix.swift', 'EditorMp4Encoder.swift', 'EditorPcmDecoder.swift', 'EditorMediaPaths.swift'].map(native).join('\n');
    const reasons = [...sources.matchAll(/EditorMediaFailure\.(?:result\(\s*\.\w+|writing\([^,)\n]+),\s*"([^"]+)"/g)].map(match => match[1])
        .flatMap(reason => reason.includes('\\(stage)') ? ['video', 'audio'].map(stage => reason.replace('\\(stage)', stage)) : [reason]);
    expect(reasons.length).toBeGreaterThan(40);
    expect([...new Set(reasons)].filter(reason => !EDITOR_EXPORT_REASONS.has(reason))).toEqual([]);
});

test('the picture step passes its own reason on instead of one shared answer', () => {
    const module = native('EditorCompositor.swift');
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

test('only a full phone speaks of its storage, and the app’s own limit and a stop have their own words', () => {
    const message = (stage: 'picture' | 'sound', code: string, soundOnly = false) => editorExportMessage(editorExportFailureDetail(stage, { code }), soundOnly);
    expect(message('picture', 'disk-full')).toBe('disk-full'); expect(message('sound', 'disk-full')).toBe('disk-full');
    expect(message('picture', 'work-limit')).toBe('work-limit'); expect(message('sound', 'interrupted')).toBe('interrupted');
    expect(message('picture', 'write-failed')).toBe('picture-failed'); expect(message('sound', 'write-failed')).toBe('sound-failed');
    expect(message('picture', 'write-failed', true)).toBe('sound-failed');
});

test('a stop that the person did not ask for is called interrupted', () => {
    expect(editorExportUnasked({ ok: false, code: 'cancelled' })).toEqual({ ok: false, code: 'interrupted' });
    expect(editorExportUnasked({ ok: false, code: 'write-failed' })).toEqual({ ok: false, code: 'write-failed' });
    expect(new EditorFrameError('cancelled').code).toBe('interrupted');
});
