import { pickDeviceAudio } from '../src/lib/beatNative/deviceAudioImport';
import {
    IMPORT_MAX_FRAMES,
    isSynthesizedEmptyWindow,
    planTrackBounds,
    resolveStructuralOrigin,
    validateTimingSegments,
} from '../src/lib/beatNative/deviceAudioTiming';

// The real media client checks every piece here, with a stand-in for the phone's reader behind it. The stand-in has the
// edges that were measured with the real reader: at 44.1 kHz a piece starts with 52 silent samples and misses 51 at its
// end; an MP3 piece can be 529 source samples longer than asked, with its sound that much later than its reported time.
const RATE = 48_000;
const owner = '11111111-1111-4111-8111-111111111111', song = '22222222-2222-4222-8222-222222222222';
const mockDisk = new Map<string, Uint8Array>();
const mockRows: { samples: Float32Array; length: number }[] = [];
let mockNative: unknown;
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => '11111111-1111-4111-8111-111111111111' }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: 'file:///cache/DocumentPicker/in.bin', name: 'Tone.mp3' }] }) }));
jest.mock('../src/lib/editorMedia', () => ({ createEditorMediaClient: () => jest.requireActual('../src/lib/editorMedia').createEditorMediaClient(mockNative) }));
jest.mock('../src/lib/beatNative/takeShared', () => ({
    putBeatTake: async (row: never) => { mockRows.push(row); return row; },
    takeAsset: (row: { label: string; length: number; sampleRate: number }) => ({ name: row.label, durationSec: row.length / row.sampleRate }),
}));
jest.mock('expo-file-system', () => {
    const uriOf = (parts: unknown[]) => parts.map((part, index) => {
        const value = typeof part === 'string' ? part : (part as { uri: string }).uri;
        return index ? value.replace(/^\/+|\/+$/g, '') : value.replace(/\/+$/g, '');
    }).join('/');
    class File {
        uri: string;
        constructor(...parts: unknown[]) { this.uri = uriOf(parts); }
        get exists() { return mockDisk.has(this.uri); }
        delete() { mockDisk.delete(this.uri); }
        async bytes() { return mockDisk.get(this.uri)!; }
        async move(target: File) { mockDisk.set(target.uri, mockDisk.get(this.uri)!); mockDisk.delete(this.uri); this.uri = target.uri; }
    }
    class Directory { uri: string; constructor(...parts: unknown[]) { this.uri = uriOf(parts); } create() { /* implied */ } list() { return []; } }
    return { Directory, File, Paths: { cache: 'file:///cache' } };
});

type Edges = { silent: number; missing: number; late: number; early: number };
const none: Edges = { silent: 0, missing: 0, late: 0, early: 0 };
const resampled = { ...none, silent: 52, missing: 51 };
/** `late` starts with the fourth piece, as in the file where it was found. */
const READERS: [string, Edges][] = [
    ['WAV 44.1 kHz', resampled], ['WAV 48 kHz', none],
    ['MP3 44.1 kHz', { ...resampled, late: 576 }], ['MP3 48 kHz', { ...none, late: 529 }],
    ['M4A 44.1 kHz', { ...resampled, early: 300 }], ['M4A 48 kHz', { ...none, early: 512 }],
    ['AAC 44.1 kHz', { ...resampled, early: 700 }], ['AAC 48 kHz', { ...none, early: 1024 }],
];
/** Sounds repeat after this many samples, so that 11 minutes of them cost little to make and to check. 441 Hz repeats there too. */
const LOOP = 16_000;
type Sound = (frame: number) => number;
const loopOf = (sound: Sound) => Float32Array.from({ length: LOOP }, (_, frame) => sound(frame));
const TONE = loopOf(frame => 0.5 * Math.sin(frame * 2 * Math.PI * 441 / RATE));
const at = (loop: Float32Array, frame: number) => loop[((frame % LOOP) + LOOP) % LOOP];
const silentPart = (frame: number) => frame > 20 * RATE && frame < 40 * RATE;

function reader(seconds: number, edges: Edges, loop = TONE, quiet: (frame: number) => boolean = () => false) {
    let pieces = 0;
    const release = jest.fn(async (_account: string, _project: string, id: string) => { mockDisk.delete(`file:///cache/${id}.f32`); });
    const decodePcm = jest.fn(async (_account: string, _project: string, _owner: string, _token: string, raw: unknown): Promise<{
        ok: boolean; artifactId: string; uri: string; kind: string; size: number; sampleRate: number; channels: number; frames: number;
        encoding: string; mixMode: string; synthesizedSilence?: boolean; segments: { offsetFrames: number; timestampUs: number; frames: number }[];
    }> => {
        const request = raw as { fromSeconds: number; toSeconds: number };
        const late = pieces++ >= (seconds === 190 ? 1 : 3) ? edges.late : 0;
        const asked = Math.round(request.fromSeconds * RATE), start = Math.max(0, asked - edges.early);
        const frames = Math.round(request.toSeconds * RATE) - start - edges.missing + late;
        const samples = new Float32Array(frames);
        for (let frame = edges.silent; frame < frames; frame++) samples[frame] = quiet(start + frame - late) ? 0 : at(loop, start + frame - late);
        const artifactId = `pcm-${pieces}`, uri = `file:///cache/${artifactId}.f32`;
        mockDisk.set(uri, new Uint8Array(samples.buffer));
        return { ok: true, artifactId, uri, kind: 'pcm', size: frames * 4, sampleRate: RATE, channels: 1, frames, encoding: 'f32le-interleaved',
            mixMode: 'web-average', synthesizedSilence: false, segments: [{ offsetFrames: 0, timestampUs: Math.round(start / RATE * 1e6), frames }] };
    });
    const duration = { ok: true, duration: seconds, durationUs: seconds * 1e6, hasVideo: false, hasAudio: true, audioCodec: 'mp4a',
        audioStartUs: 0, audioDurationUs: seconds * 1e6, sampleRate: RATE, channels: 2, audioSampleRate: RATE, audioChannels: 2, size: 1000 };
    const none = jest.fn(async () => ({}));
    mockNative = {
        capabilities: async () => ({ ok: true, available: true, platform: 'ios', protocolVersion: 1, operations: { inspect: true, decodePcm: true } }),
        setOwner: none, setProjectGeneration: none, cancel: jest.fn(), cancelProject: none, inspect: async () => duration, decodePcm, release,
        sampleFrames: none, mixAudio: none, beginEncode: none, appendFrameBatch: none, finishEncode: none, addListener: () => ({ remove: () => undefined }),
    };
    return { decodePcm, release };
}
beforeEach(() => { mockDisk.clear(); mockRows.length = 0; mockDisk.set('file:///cache/DocumentPicker/in.bin', new Uint8Array([1])); });

/** The largest distance from the original, apart from the reader's own edges at the very start and end of the file. */
function worst(samples: Float32Array, loop = TONE, quiet: (frame: number) => boolean = () => false) {
    let most = 0;
    for (let frame = 60; frame < samples.length - 60; frame++) {
        const distance = Math.abs(samples[frame] - (quiet(frame) ? 0 : loop[frame % LOOP]));
        if (distance > most) most = distance;
    }
    return most;
}

describe.each(READERS)('%s', (_name, edges) => {
    test.each([[65, 65, false], [190, 190, false], [660, 600, true]])('a steady tone of %s seconds is joined without a hole', async (seconds, kept, cut) => {
        const { decodePcm, release } = reader(seconds, edges);
        const result = await pickDeviceAudio(song);
        expect(result).toMatchObject({ cut, asset: { durationSec: kept } });
        expect(mockRows[0].samples).toHaveLength(kept * RATE);
        expect(worst(mockRows[0].samples)).toBeLessThan(0.002);
        expect(release).toHaveBeenCalledTimes(decodePcm.mock.calls.length);
    });
});

test('music that changes all the time is joined at the right sample', async () => {
    // Repeatable noise: a join that is one sample off is as wrong as any other.
    const noise = loopOf(frame => { const value = Math.sin(frame * 12.9898) * 43758.5453; return (value - Math.floor(value) - 0.5) * 0.8; });
    reader(190, { ...resampled, late: 576 }, noise);
    await pickDeviceAudio(song);
    expect(worst(mockRows[0].samples, noise)).toBeLessThan(1e-6);
});

test('silence in the middle of a sound stays silent and keeps its length', async () => {
    reader(65, resampled, TONE, silentPart);
    await pickDeviceAudio(song);
    expect(mockRows[0].samples).toHaveLength(65 * RATE);
    expect(worst(mockRows[0].samples, TONE, silentPart)).toBeLessThan(0.002);
});

test('a file that gives only silence is not added', async () => {
    reader(0.026, none, new Float32Array(LOOP));
    await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_invalid');
    expect(mockRows).toHaveLength(0);
});

/**
 * A file whose sound does not fill it. `spans` are the parts with sound, in seconds of the file. Like the real reader it
 * gives small buffers with their own time in the file, leaves out what has no sound, and gives silence when a whole range
 * has none. `info` is what the file says about its sound track.
 */
function timedReader(spans: [number, number][], info: { start: number; length: number }, fileSeconds: number, loop = TONE) {
    const BUFFER = 8192;
    const { decodePcm } = reader(fileSeconds, none);
    let pieces = 0;
    (mockNative as { inspect: unknown }).inspect = async () => ({ ok: true, duration: fileSeconds, hasVideo: false, hasAudio: true, audioCodec: 'mp4a',
        audioStartUs: Math.round(info.start * 1e6), audioDurationUs: Math.round(info.length * 1e6) });
    decodePcm.mockImplementation(async (_account, _project, _owner, _token, raw) => {
        const request = raw as { fromSeconds: number; toSeconds: number }, parts: [number, number][] = [];
        for (const span of spans) {
            const from = Math.round(Math.max(span[0], request.fromSeconds) * RATE), to = Math.round(Math.min(span[1], request.toSeconds) * RATE);
            for (let start = from; start < to; start += BUFFER) parts.push([start, Math.min(BUFFER, to - start)]);
        }
        const empty = !parts.length;
        if (empty) parts.push([Math.round(request.fromSeconds * RATE), Math.round((request.toSeconds - request.fromSeconds) * RATE)]);
        const frames = parts.reduce((sum, [, count]) => sum + count, 0), samples = new Float32Array(frames);
        let offset = 0;
        const segments = parts.map(([start, count]) => {
            if (!empty) for (let index = 0; index < count; index++) samples[offset + index] = at(loop, start + index);
            const segment = { offsetFrames: offset, timestampUs: Math.round(start / RATE * 1e6), frames: count };
            offset += count;
            return segment;
        });
        const artifactId = `timed-${++pieces}`, uri = `file:///cache/${artifactId}.f32`;
        mockDisk.set(uri, new Uint8Array(samples.buffer));
        return { ok: true, artifactId, uri, kind: 'pcm', size: frames * 4, sampleRate: RATE, channels: 1, frames, encoding: 'f32le-interleaved', mixMode: 'web-average', synthesizedSilence: empty, segments };
    });
    return { decodePcm };
}
/** The take must be the file from `start` on, with silence only where `spans` has no sound. */
function follows(samples: Float32Array, start: number, spans: [number, number][], loop = TONE) {
    const origin = Math.round(start * RATE);
    let most = 0;
    for (let frame = 0; frame < samples.length; frame++) {
        const time = (frame + origin) / RATE;
        // Half a millisecond beside the edge of a part is not judged: buffer times are whole microseconds.
        if (spans.some(span => Math.abs(time - span[0]) < 0.0005 || Math.abs(time - span[1]) < 0.0005)) continue;
        const wanted = spans.some(([from, to]) => time >= from && time < to) ? at(loop, frame + origin) : 0;
        most = Math.max(most, Math.abs(samples[frame] - wanted));
    }
    return most;
}

describe('sound that does not start with the file keeps its pause', () => {
    test.each<[string, { start: number; length: number }, number, number]>([
        ['the file gives the late start', { start: 5, length: 20 }, 5, 20],
        ['the file counts the empty part as sound', { start: 0, length: 25 }, 5, 20],
        ['a longer sound that needs several pieces', { start: 5, length: 70 }, 5, 70],
        ['the empty part is longer than one piece', { start: 0, length: 60 }, 40, 20],
        ['the empty part is longer than one piece and the file says so', { start: 40, length: 20 }, 40, 20],
    ])('%s', async (_name, info, start, length) => {
        const spans: [number, number][] = [[start, start + length]];
        timedReader(spans, info, start + length);
        const result = await pickDeviceAudio(song);
        expect(result).toMatchObject({ cut: false, asset: { durationSec: start + length } });
        expect(follows(mockRows[0].samples, 0, spans)).toBeLessThan(0.002);
    });

    test.each([[595, false], [596, true]])('the limit of 600 seconds counts the pause before %s seconds of sound', async (length, cut) => {
        timedReader([[5, 5 + length]], { start: 0, length: 5 + length }, 5 + length);
        expect(await pickDeviceAudio(song)).toMatchObject({ cut, asset: { durationSec: 600 } });
        expect(follows(mockRows[0].samples, 0, [[5, 5 + length]])).toBeLessThan(0.002);
    });

    test('silence that is really in the file stays, however long', async () => {
        // Real encoded audio delivers multiple sample buffers of zeros from t=0.
        const BUFFER = 8192;
        const { decodePcm } = reader(60, none);
        decodePcm.mockImplementation(async (_account, _project, _owner, _token, raw) => {
            const request = raw as { fromSeconds: number; toSeconds: number };
            const fromFrame = Math.round(request.fromSeconds * RATE);
            const toFrame = Math.round(request.toSeconds * RATE);
            const frames = toFrame - fromFrame;
            const samples = new Float32Array(frames);
            for (let frame = 0; frame < frames; frame++) {
                const abs = fromFrame + frame;
                samples[frame] = abs < 40 * RATE ? 0 : at(TONE, abs);
            }
            const segments = [];
            for (let offset = 0; offset < frames; offset += BUFFER) {
                const count = Math.min(BUFFER, frames - offset);
                segments.push({ offsetFrames: offset, timestampUs: Math.round((fromFrame + offset) / RATE * 1e6), frames: count });
            }
            const artifactId = `enc-${fromFrame}`, uri = `file:///cache/${artifactId}.f32`;
            mockDisk.set(uri, new Uint8Array(samples.buffer));
            return { ok: true, artifactId, uri, kind: 'pcm', size: frames * 4, sampleRate: RATE, channels: 1, frames, encoding: 'f32le-interleaved', mixMode: 'web-average', synthesizedSilence: false, segments };
        });
        expect(await pickDeviceAudio(song)).toMatchObject({ cut: false, skippedLead: false, asset: { durationSec: 60 } });
        expect(worst(mockRows[0].samples, TONE, frame => frame < 40 * RATE)).toBeLessThan(0.002);
    });
});

describe('structural timing rules at the 600s boundary (no loudness-threshold stripping)', () => {
    const encodedSilenceReader = (totalSeconds: number, soundStartSeconds: number, loop = TONE, options: { singleSegment?: boolean; synthesizedSilence?: boolean | undefined } = {}) => {
        const BUFFER = 8192;
        const { decodePcm } = reader(totalSeconds, none);
        let pieces = 0;
        decodePcm.mockImplementation(async (_account, _project, _owner, _token, raw) => {
            const request = raw as { fromSeconds: number; toSeconds: number };
            const fromFrame = Math.round(request.fromSeconds * RATE);
            const toFrame = Math.round(request.toSeconds * RATE);
            const frames = toFrame - fromFrame;
            const samples = new Float32Array(frames);
            const soundStartFrame = Math.round(soundStartSeconds * RATE);
            for (let frame = 0; frame < frames; frame++) {
                const abs = fromFrame + frame;
                samples[frame] = abs < soundStartFrame ? 0 : at(loop, abs);
            }
            const segments = options.singleSegment
                ? [{ offsetFrames: 0, timestampUs: Math.round(fromFrame / RATE * 1e6), frames }]
                : (() => {
                    const built = [];
                    for (let offset = 0; offset < frames; offset += BUFFER) {
                        const count = Math.min(BUFFER, frames - offset);
                        built.push({ offsetFrames: offset, timestampUs: Math.round((fromFrame + offset) / RATE * 1e6), frames: count });
                    }
                    return built;
                })();
            const artifactId = `enc-${++pieces}`, uri = `file:///cache/${artifactId}.f32`;
            mockDisk.set(uri, new Uint8Array(samples.buffer));
            const synthesizedField = 'synthesizedSilence' in options
                ? (options.synthesizedSilence === undefined ? {} : { synthesizedSilence: options.synthesizedSilence })
                : { synthesizedSilence: false };
            return { ok: true, artifactId, uri, kind: 'pcm', size: frames * 4, sampleRate: RATE, channels: 1, frames, encoding: 'f32le-interleaved', mixMode: 'web-average', ...synthesizedField, segments };
        });
        return { decodePcm };
    };

    test.each([['structural empty lead', false], ['encoded zeros', true]])('sound at 599s preserves time zero and reports cut only (%s)', async (_name, encoded) => {
        const spans: [number, number][] = [[599, 630]];
        if (encoded) encodedSilenceReader(630, 599); else timedReader(spans, { start: 0, length: 630 }, 630);
        expect(await pickDeviceAudio(song)).toMatchObject({ cut: true, skippedLead: false, asset: { durationSec: 600 } });
        expect(follows(mockRows[0].samples, 0, spans)).toBeLessThan(0.002);
    });

    test.each([
        ['structural track start at exact 600s', { start: 600, length: 20 }, [[600, 620]] as [number, number][], 620, 600, 20, false],
        ['empty edit lead ending at 600.5s', { start: 0, length: 630 }, [[600.5, 630]] as [number, number][], 630, 600.5, 29.5, false],
        ['structural 1-hour empty track start (3600s)', { start: 3600, length: 20 }, [[3600, 3620]] as [number, number][], 3620, 3600, 20, false],
        ['1-hour empty edit lead inside 0-based track (3600s)', { start: 0, length: 3620 }, [[3600, 3620]] as [number, number][], 3620, 3600, 20, false],
        ['structural 1-hour lead + 620s audio reports both skippedLead and cut', { start: 3600, length: 620 }, [[3600, 4220]] as [number, number][], 4220, 3600, 600, true],
    ])('%s', async (_name, info, spans, fileSeconds, expectedOrigin, expectedDuration, expectedCut) => {
        const { decodePcm } = timedReader(spans, info, fileSeconds);
        const result = await pickDeviceAudio(song);
        expect(result).toMatchObject({ skippedLead: true, cut: expectedCut, asset: { durationSec: expectedDuration } });
        expect(follows(mockRows[0].samples, expectedOrigin, spans)).toBeLessThan(0.002);
        // When the track metadata itself declares audioStartUs >= 600s, never scan empty lead before it.
        if (info.start >= 600) {
            expect((decodePcm.mock.calls[0][4] as { fromSeconds: number }).fromSeconds).toBe(info.start);
        }
    });

    test('intentional encoded silence past 600s is NEVER stripped by amplitude threshold or saved empty', async () => {
        encodedSilenceReader(630, 600.5);
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_invalid');
        expect(mockRows).toHaveLength(0);
    });

    test.each<[string, boolean | undefined]>([
        ['explicit synthesizedSilence: false', false],
        ['omitted synthesizedSilence (fail closed)', undefined],
    ])('630s single-segment encoded silence across 600s boundary (%s) never skips real media or pulls 616s music forward', async (_label, synthesizedSilence) => {
        const { decodePcm } = encodedSilenceReader(630, 616, TONE, { singleSegment: true, synthesizedSilence });
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_invalid');
        expect(mockRows).toHaveLength(0);
        // Must stop at the 600s window boundary rather than scanning past 600s to 616s.
        const maxTo = Math.max(...decodePcm.mock.calls.map(call => (call[4] as { toSeconds: number }).toSeconds));
        expect(maxTo).toBe(600);
    });

    test('630s single-segment encoded silence for 599s preserves time zero and keeps 599..600s music', async () => {
        encodedSilenceReader(630, 599, TONE, { singleSegment: true, synthesizedSilence: false });
        expect(await pickDeviceAudio(song)).toMatchObject({ cut: true, skippedLead: false, asset: { durationSec: 600 } });
        expect(follows(mockRows[0].samples, 0, [[599, 630]])).toBeLessThan(0.002);
    });

    test('630s true container empty-edit lead ending at 616s (synthesizedSilence: true) rebases to 616s with 14s take', async () => {
        timedReader([[616, 630]], { start: 0, length: 630 }, 630);
        expect(await pickDeviceAudio(song)).toMatchObject({ skippedLead: true, cut: false, asset: { durationSec: 14 } });
        expect(follows(mockRows[0].samples, 616, [[616, 630]])).toBeLessThan(0.002);
    });

    test('quiet fade-in below old 1e-4 threshold is preserved at 0s and when rebased at 600s', async () => {
        // Peak 5e-5 (~ -86 dB), strictly below the retired 1e-4 amplitude threshold.
        const quietFade = loopOf(frame => 5e-5 * Math.sin(frame * 2 * Math.PI * 441 / RATE));
        timedReader([[0, 10]], { start: 0, length: 10 }, 10, quietFade);
        const fromZero = await pickDeviceAudio(song);
        expect(fromZero).toMatchObject({ skippedLead: false, cut: false, asset: { durationSec: 10 } });
        expect(follows(mockRows[0].samples, 0, [[0, 10]], quietFade)).toBeLessThan(1e-6);

        mockRows.length = 0;
        timedReader([[600, 620]], { start: 600, length: 20 }, 620, quietFade);
        const rebased = await pickDeviceAudio(song);
        expect(rebased).toMatchObject({ skippedLead: true, cut: false, asset: { durationSec: 20 } });
        expect(mockRows[0].samples).toHaveLength(20 * RATE);
        expect(follows(mockRows[0].samples, 600, [[600, 620]], quietFade)).toBeLessThan(1e-6);
    });

    test('exact ±1 frame boundary and pure structural timing helpers', () => {
        expect(resolveStructuralOrigin(IMPORT_MAX_FRAMES - 1, IMPORT_MAX_FRAMES + 48_000)).toEqual({
            originFrame: 0,
            windowEndFrame: IMPORT_MAX_FRAMES,
            totalFrames: IMPORT_MAX_FRAMES,
            skippedLead: false,
            cut: true,
        });
        expect(resolveStructuralOrigin(IMPORT_MAX_FRAMES, IMPORT_MAX_FRAMES + 20 * RATE)).toEqual({
            originFrame: IMPORT_MAX_FRAMES,
            windowEndFrame: IMPORT_MAX_FRAMES + 20 * RATE,
            totalFrames: 20 * RATE,
            skippedLead: true,
            cut: false,
        });
        expect(planTrackBounds({ durationUs: 25_000_000, audioStartUs: 5_000_000, audioDurationUs: 20_000_000 })).toEqual({
            trackStartFrame: 5 * RATE,
            fileEndFrame: 25 * RATE,
        });
        expect(planTrackBounds({ durationUs: 0 })).toBeNull();
        expect(validateTimingSegments([{ offsetFrames: 0, timestampUs: 0, frames: 100 }], 100)).toBe(true);
        expect(validateTimingSegments([{ offsetFrames: 5, timestampUs: 0, frames: 95 }], 100)).toBe(false);
        expect(validateTimingSegments(undefined, 100)).toBe(false);
        const zeros = new Float32Array(RATE);
        expect(isSynthesizedEmptyWindow(zeros, [{ offsetFrames: 0, timestampUs: 0, frames: RATE }], 0, 1, true, RATE)).toBe(true);
        // Genuine single-segment encoded silence (synthesizedSilence false or omitted) is NEVER treated as a synthesized gap.
        expect(isSynthesizedEmptyWindow(zeros, [{ offsetFrames: 0, timestampUs: 0, frames: RATE }], 0, 1, false, RATE)).toBe(false);
        expect(isSynthesizedEmptyWindow(zeros, [{ offsetFrames: 0, timestampUs: 0, frames: RATE }], 0, 1, undefined, RATE)).toBe(false);
        // Multi-buffer encoded silence is never treated as a synthesized empty window even if flagged.
        expect(isSynthesizedEmptyWindow(zeros, [
            { offsetFrames: 0, timestampUs: 0, frames: RATE / 2 },
            { offsetFrames: RATE / 2, timestampUs: 500_000, frames: RATE / 2 },
        ], 0, 1, true, RATE)).toBe(false);
        // A quiet non-zero sample is never treated as a synthesized empty window even if flagged.
        const quiet = new Float32Array(RATE); quiet[100] = 1e-6;
        expect(isSynthesizedEmptyWindow(quiet, [{ offsetFrames: 0, timestampUs: 0, frames: RATE }], 0, 1, true, RATE)).toBe(false);
    });
});

describe('a gap in the sound keeps its place and length', () => {
    test.each<[string, [number, number][], number]>([
        ['inside a piece', [[0, 6], [9, 20]], 20],
        ['discontinuous after late track start (5s start, gap 8..12s, ends 25s)', [[5, 8], [12, 25]], 25],
        ['inside a later piece', [[0, 33], [35, 65]], 65],
        ['where two pieces meet', [[0, 28.4], [28.7, 65]], 65],
        ['longer than a piece', [[0, 10], [75, 90]], 90],
    ])('%s', async (_name, spans, length) => {
        timedReader(spans, { start: spans[0][0], length: length - spans[0][0] }, length);
        await pickDeviceAudio(song);
        expect(mockRows[0].samples).toHaveLength(length * RATE);
        expect(follows(mockRows[0].samples, 0, spans)).toBeLessThan(0.002);
    });
});

test.each([['from the start', 0], ['after a small encoder delay', 0.044]])('sound %s is read as before', async (_name, start) => {
    const { decodePcm } = timedReader([[start, 65]], { start: 0, length: 65 }, 65);
    await pickDeviceAudio(song);
    expect(decodePcm.mock.calls.map(call => call[4])).toMatchObject([[0, 29], [28, 57], [56, 65]].map(([fromSeconds, toSeconds]) => ({ fromSeconds, toSeconds })));
    expect(mockRows[0].samples).toHaveLength(65 * RATE);
    expect(follows(mockRows[0].samples, 0, [[start, 65]])).toBeLessThan(0.002);
});
