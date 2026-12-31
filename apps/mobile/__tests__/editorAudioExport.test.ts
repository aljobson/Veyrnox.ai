import { exportEditorWav, pcm16, waveHeader, type EditorAudioExportDependencies } from '../src/lib/editorAudioExport';
import { LARGEST_EXPORT_LIMITS } from '../src/lib/editorMedia/exportLimits';
import type { PcmArtifact } from '../src/lib/editorMedia/protocol';
import { webSequenceV3 } from './fixtures/webSequenceV3';

const pcm = (samples: readonly number[], channels: 1 | 2 = 2): { artifact: PcmArtifact; bytes: Uint8Array } => {
    const bytes = new Uint8Array(samples.length * 4), view = new DataView(bytes.buffer);
    samples.forEach((sample, index) => view.setFloat32(index * 4, sample, true));
    return { bytes, artifact: { artifactId: 'mixed-audio', uri: 'file:///mixed.pcm', kind: 'pcm', size: bytes.length,
        sampleRate: 48000, channels, frames: samples.length / channels, encoding: 'f32le-interleaved' } };
};

/** The mix on disk and the sound file that it becomes, both read and written in pieces. */
const files = (bytes: Uint8Array, size = bytes.length) => {
    const reads: number[] = [], pieces: Uint8Array[] = [];
    let offset = 0;
    const read = jest.fn(async (count: number) => {
        const piece = bytes.slice(offset, offset + count);
        offset += piece.length; reads.push(piece.length);
        return piece;
    });
    const close = jest.fn(), discard = jest.fn();
    const finish = jest.fn(() => pieces.reduce((sum, piece) => sum + piece.length, 0));
    const openMix = jest.fn(() => ({ size, read, close }));
    const createWave = jest.fn(() => ({ uri: 'file:///finished.wav', write: async (piece: Uint8Array) => { pieces.push(piece); }, finish, discard }));
    const written = () => { const all = new Uint8Array(finish()); pieces.reduce((at, piece) => { all.set(piece, at); return at + piece.length; }, 0); return all; };
    return { openMix, createWave, read, close, discard, reads, written };
};
const mixed = (artifact: PcmArtifact) => jest.fn(async () => ({ ok: true as const, value: artifact }));

test('describes the mix as standard 16-bit sound', () => {
    const header = waveHeader(5, 1, 48000), view = new DataView(header.buffer);
    expect(header.length).toBe(44);
    expect(new TextDecoder().decode(header.slice(0, 4))).toBe('RIFF');
    expect(new TextDecoder().decode(header.slice(8, 12))).toBe('WAVE');
    expect(view.getUint32(4, true)).toBe(44 - 8 + 10);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(10);
    const sound = new DataView(pcm16(pcm([-1, -.5, 0, .5, 1], 1).bytes).buffer);
    expect([0, 2, 4, 6, 8].map(at => sound.getInt16(at, true))).toEqual([-32768, -16384, 0, 16384, 32767]);
});

test('exports, validates and releases the transient mixed-audio spool', async () => {
    const source = pcm([-.25, .25, -.5, .5]), disk = files(source.bytes), release = jest.fn(async () => undefined);
    const result = await exportEditorWav({ timeline: webSequenceV3() }, { prepareAudio: mixed(source.artifact), ...disk, release });
    expect(result).toEqual({ ok: true, artifact: expect.objectContaining({ kind: 'wav', uri: 'file:///finished.wav',
        size: 52, sampleRate: 48000, channels: 2, frames: 2, durationUs: 42 }) });
    expect(disk.written().length).toBe(52);
    expect(disk.close).toHaveBeenCalledTimes(1);
    expect(disk.discard).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('mixed-audio');
});

test('a long mix never sits in memory whole, and every sample keeps its place', async () => {
    const seconds = 3.5, source = pcm(Array.from({ length: 48_000 * 2 * seconds }, (_, index) => (index % 1000) / 1000 - .5));
    const disk = files(source.bytes), progress: number[] = [];
    const result = await exportEditorWav({ timeline: webSequenceV3(), onProgress: value => progress.push(value) },
        { prepareAudio: mixed(source.artifact), ...disk, release: jest.fn(async () => undefined) });
    expect(result.ok).toBe(true);
    expect(disk.reads).toEqual([384_000, 384_000, 384_000, 192_000]);
    expect(Buffer.from(disk.written().slice(44)).equals(Buffer.from(pcm16(source.bytes)))).toBe(true);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress[progress.length - 1]).toBe(1);
});

test('a mix that is shorter than it says leaves no sound file behind', async () => {
    const source = pcm([.1, .2, .3, .4]), disk = files(source.bytes.slice(0, 8), source.bytes.length), release = jest.fn(async () => undefined);
    await expect(exportEditorWav({ timeline: webSequenceV3() }, { prepareAudio: mixed(source.artifact), ...disk, release })).resolves
        .toEqual({ ok: false, code: 'write-failed', detail: expect.objectContaining({ code: 'corrupt-media' }) });
    expect(disk.discard).toHaveBeenCalledTimes(1);
    expect(disk.close).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith('mixed-audio');
});

test('a cancel before the sound is written opens nothing and keeps no spool', async () => {
    const source = pcm([0, 0]), disk = files(source.bytes), release = jest.fn(async () => undefined), controller = new AbortController();
    const prepareAudio = jest.fn(async () => { controller.abort(); return { ok: true as const, value: source.artifact }; });
    await expect(exportEditorWav({ timeline: webSequenceV3(), signal: controller.signal }, { prepareAudio, ...disk, release }))
        .resolves.toEqual({ ok: false, code: 'cancelled' });
    expect(disk.openMix).not.toHaveBeenCalled();
    expect(disk.createWave).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledWith('mixed-audio');
});

test('a tap on Cancel is heard while a long sound file is written', async () => {
    const source = pcm(Array.from({ length: 48_000 * 2 * 4 }, () => 0)), disk = files(source.bytes), controller = new AbortController();
    const tap = setTimeout(() => controller.abort(), 0);
    await expect(exportEditorWav({ timeline: webSequenceV3(), signal: controller.signal }, { prepareAudio: mixed(source.artifact), ...disk, release: jest.fn(async () => undefined) }))
        .resolves.toEqual({ ok: false, code: 'cancelled' });
    clearTimeout(tap);
    expect(disk.reads.length).toBeLessThan(4); expect(disk.discard).toHaveBeenCalledTimes(1);
});

test('a cancel part-way through removes the unfinished sound file', async () => {
    const source = pcm(new Array(48_000 * 2 * 2).fill(.1)), disk = files(source.bytes), controller = new AbortController();
    const createWave = () => { const wave = disk.createWave(); return { ...wave, write: async (piece: Uint8Array) => { await wave.write(piece); if (piece.length > 44) controller.abort(); } }; };
    await expect(exportEditorWav({ timeline: webSequenceV3(), signal: controller.signal },
        { prepareAudio: mixed(source.artifact), openMix: disk.openMix, createWave, release: jest.fn(async () => undefined) })).resolves.toEqual({ ok: false, code: 'cancelled' });
    expect(disk.read).toHaveBeenCalledTimes(1);
    expect(disk.discard).toHaveBeenCalledTimes(1);
});

test('only a build that says it can exports more than 30 seconds of sound', async () => {
    const base = webSequenceV3(), first = base.video[0], timeline = { ...base, video: [{ ...first, start: base.fps * 40 }, ...base.video.slice(1)] };
    const source = pcm([.1, .1]), disk = files(source.bytes), dependencies = { prepareAudio: mixed(source.artifact), ...disk, release: jest.fn(async () => undefined) };
    expect((await exportEditorWav({ timeline }, dependencies)).ok).toBe(false);
    expect(dependencies.prepareAudio).not.toHaveBeenCalled();
    expect((await exportEditorWav({ timeline, limits: LARGEST_EXPORT_LIMITS }, dependencies)).ok).toBe(true);
});

test('a stop that nobody asked for is not called a cancel', async () => {
    const dependencies: EditorAudioExportDependencies = { ...files(new Uint8Array()),
        prepareAudio: jest.fn(async () => ({ ok: false as const, code: 'cancelled' })), release: jest.fn() };
    await expect(exportEditorWav({ timeline: webSequenceV3() }, dependencies)).resolves
        .toEqual({ ok: false, code: 'native-media', nativeCode: 'interrupted', detail: { stage: 'sound', code: 'interrupted' } });
});
