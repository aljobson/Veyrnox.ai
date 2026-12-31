import { createNativeEditorCompositor } from '../src/lib/editorCompositorNative';
import { CANONICAL_EDITOR_COMPOSITOR_CAPABILITIES, type EditorCompositorFrame } from '../src/lib/editorLocalExport';
import { EditorFrameError, editorExportCode, editorExportFailureDetail } from '../src/lib/editorExportFailure';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The drawing code, which is kept in one Swift file for each subject. */
const drawing = ['', 'Layers', 'Images', 'Pixels', 'Text'].map(part =>
    readFileSync(resolve(__dirname, `../modules/editor-media/ios/EditorCompositor${part}.swift`), 'utf8')).join('\n');

const frame = { index: 0, timestampUs: 0, width: 640, height: 360, plan: { frame: 0, referenceSize: { width: 1280, height: 720 },
    background: '#000000', visuals: [], texts: [], capabilities: { exact: true, requirements: [], unsupported: [] } } } as EditorCompositorFrame;
const native = () => ({ capabilities: jest.fn(async () => ({ ok: true, platform: 'ios', protocolVersion: 2, features: CANONICAL_EDITOR_COMPOSITOR_CAPABILITIES })),
    discardFrames: jest.fn(),
    renderFrame: jest.fn(async () => ({ ok: true, version: 1, uri: 'file:///cache/vx-frame-1.rgba', index: 0, timestampUs: 0,
        byteLength: 640 * 360 * 4, width: 640, height: 360, stride: 640 * 4, pixelFormat: 'rgba8', colorSpace: 'srgb' })) });

test('passes one canonical plan to the native compositor and validates the S9 descriptor', async () => {
    const module = native(), render = createNativeEditorCompositor('account', 'project', { media: 'file:///documents/source.mp4' }, module);
    await expect(render(frame, new AbortController().signal)).resolves.toMatchObject({ index: 0, width: 640, height: 360, pixelFormat: 'rgba8' });
    expect(module.renderFrame).toHaveBeenCalledWith('account', 'project', expect.stringMatching(/^compositor-/), expect.stringMatching(/^frame-/),
        expect.stringContaining('"referenceSize"'), { media: 'file:///documents/source.mp4' }, { width: 640, height: 360, index: 0, timestampUs: 0 });
});

test('fails closed for missing modules, remote sources and malformed native output', async () => {
    await expect(createNativeEditorCompositor('account', 'project', {}, null)(frame, new AbortController().signal)).rejects.toThrow('module-missing');
    await expect(createNativeEditorCompositor('account', 'project', { media: 'https://example.test/source.mp4' }, native())(frame, new AbortController().signal)).rejects.toThrow('invalid-input');
    const bad = native(); bad.renderFrame.mockResolvedValueOnce({ ok: true, version: 1, uri: 'file:///cache/vx-frame-1.rgba', index: 1, timestampUs: 0,
        byteLength: 1, width: 640, height: 360, stride: 2560, pixelFormat: 'rgba8', colorSpace: 'srgb' });
    await expect(createNativeEditorCompositor('account', 'project', {}, bad)(frame, new AbortController().signal)).rejects.toMatchObject({ code: 'write-failed', reason: 'invalid-frame-descriptor' });
});

test.each([
    ['corrupt-media', 'compositor-filter-failed', 'compositor-filter-failed'],
    ['invalid-input', 'compositor-source-unavailable', 'compositor-source-unavailable'],
    ['corrupt-media', '/var/mobile/holiday.mov', 'unknown'],
    ['corrupt-media', 'holiday', 'unknown'],
])('a refused frame keeps a listed reason and hides anything else: %s %s', async (code, reason, expected) => {
    const module = native(); module.renderFrame.mockResolvedValueOnce({ ok: false, code, reason } as never);
    const failure = await createNativeEditorCompositor('account', 'project', {}, module)(frame, new AbortController().signal).catch(error => error);
    expect(failure).toMatchObject({ code, reason: expected });
    expect(String(failure.message)).not.toContain('holiday');
});

test('a drawing call which the phone refuses outright gives one safe code', async () => {
    const module = native(); module.renderFrame.mockRejectedValueOnce(Object.assign(Error('refused file:///holiday.mov'), { code: 'ERR_HOLIDAY' }));
    const failure = await createNativeEditorCompositor('account', 'project', {}, module)(frame, new AbortController().signal).catch(error => error);
    expect(failure).toBeInstanceOf(EditorFrameError);
    expect(failure).toMatchObject({ code: 'native-call-refused', message: 'native-call-refused' });
    expect(editorExportCode(editorExportFailureDetail('picture', failure, 0))).toBe('picture, native-call-refused, frame 0');
});

test('a drawing call refused after the person cancels stays cancelled', async () => {
    const controller = new AbortController(), module = native();
    module.renderFrame.mockImplementationOnce(async () => { controller.abort(); throw Error('refused'); });
    await expect(createNativeEditorCompositor('account', 'project', {}, module)(frame, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
});

test('an export asks for its pictures in memory, and the preview still reads files', async () => {
    const file = native(), memory = native();
    await createNativeEditorCompositor('account', 'project', {}, file)(frame, new AbortController().signal).catch(() => undefined);
    await createNativeEditorCompositor('account', 'project', {}, memory, true)(frame, new AbortController().signal).catch(() => undefined);
    // A build from before this gets exactly the request that it always got.
    const asked = (module: typeof file) => (module.renderFrame.mock.calls as unknown[][])[0][6];
    expect(asked(file)).not.toHaveProperty('inMemory');
    expect(asked(memory)).toMatchObject({ inMemory: true });
});

test('the phone asks for every value of the frame request and keeps its checks', () => {
    const protocol = readFileSync(resolve(__dirname, '../modules/editor-media/ios/EditorMediaProtocol.swift'), 'utf8');
    const record = protocol.match(/struct RenderFrameRequest: Record \{\n([\s\S]*?)\n\}/)?.[1].trim().split('\n').map(line => line.trim()).filter(line => !line.startsWith('///'));
    expect(record).toEqual(['@Field(.required) var width: Int = 0', '@Field(.required) var height: Int = 0',
        '@Field(.required) var index: Int = 0', '@Field(.required) var timestampUs: Int64 = 0', '@Field var inMemory: Bool = false']);
    for (const check of ['EditorExportLimits.allows(width: width, height: height)',
        '(0..<EditorExportLimits.frames).contains(index), (0...EditorExportLimits.microseconds).contains(timestampUs)']) expect(drawing).toContain(check);
});

test('discards a frame which completes after the caller aborts', async () => {
    const controller = new AbortController(), module = native();
    module.renderFrame.mockImplementationOnce(async () => { controller.abort(); return { ok: true, version: 1,
        uri: 'file:///cache/vx-frame-late.rgba', index: 0, timestampUs: 0, byteLength: 640 * 360 * 4,
        width: 640, height: 360, stride: 640 * 4, pixelFormat: 'rgba8', colorSpace: 'srgb' }; });
    await expect(createNativeEditorCompositor('account', 'project', {}, module)(frame, controller.signal))
        .rejects.toMatchObject({ name: 'AbortError' });
    expect(module.discardFrames).toHaveBeenCalledWith('account', 'project', expect.any(String), expect.any(String),
        ['file:///cache/vx-frame-late.rgba']);
});

test('native semantic masks are converted to a Core Graphics grayscale clip mask', () => {
    const contract = readFileSync(resolve(__dirname, '../modules/editor-media/ios/EditorSemanticMaskContract.swift'), 'utf8');
    const fixture = JSON.parse(readFileSync(resolve(__dirname, '../../../tests/fixtures/editorSemanticMaskPixels.json'), 'utf8')) as { cases: unknown[] };
    expect(fixture.cases).toHaveLength(5);
    expect(drawing).toContain('let mask = personMask(decodedMask, part: ');
    expect(drawing).toContain('.flatMap { grayMask($0, hasAlpha: picture.hasAlpha) }');
    expect(drawing).toContain('clipUpright(to: destination, mask: mask, context)');
    expect(drawing).toContain('bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width');
    expect(drawing).toContain('space: CGColorSpaceCreateDeviceGray()');
    expect(drawing).toContain('CGImageAlphaInfo.none.rawValue');
    expect(drawing).toContain('EditorSemanticMaskContract.confidence');
    expect(contract).toContain('if hasAlpha { return alpha }');
    expect(contract).toContain('Double(red) * 0.2126 + Double(green) * 0.7152');
    expect(drawing).not.toContain('private static func alphaMask');
});

test('native compositor paints opted-in overlays between the subject base and person matte', () => {
    expect(drawing).toContain('private static func subjectCompositeOrder');
    expect(drawing).toContain('result.append(.visual(index, .base))');
    expect(drawing).toContain('result.append(contentsOf: behindVisuals.map { .visual($0, .normal) })');
    expect(drawing).toContain('result.append(contentsOf: behindTexts.map { .text($0) })');
    expect(drawing).toContain('result.append(.visual(index, .foreground))');
    expect(drawing).toContain('if semantic != .base, let semanticMask = clip["semanticMask"]');
    expect(drawing).toContain('if semantic != .foreground {');
});

test('motion worker is visible to the editor-media lifecycle worker and legacy compositor audio is gone', () => {
    const compositor = readFileSync(resolve(__dirname, '../modules/editor-media/ios/VeyrnoxEditorMediaModule.swift'), 'utf8');
    const advanced = readFileSync(resolve(__dirname, '../modules/editor-media/ios/EditorAdvancedAudioMix.swift'), 'utf8');
    expect(compositor).toContain('\nfinal class EditorMotionWorker {');
    expect(compositor).not.toContain('\nprivate final class EditorMotionWorker {');
    expect(compositor + drawing).not.toContain('static func mixAudio(');
    expect(compositor + drawing).not.toContain('private static func mixClip(');
    expect(advanced).toContain('EditorAudioOutputContract.normalize(rawURL, peak: peak');
});

test('native colour picker presents from the Expo current controller above React Native modals', () => {
    const compositor = readFileSync(resolve(__dirname, '../modules/editor-media/ios/VeyrnoxEditorMediaModule.swift'), 'utf8');
    expect(compositor).toContain('appContext?.utilities?.currentViewController()');
    expect(compositor).toContain('session.controller.modalPresentationStyle = .pageSheet');
    expect(compositor).not.toContain('private static func topViewController()');
});
