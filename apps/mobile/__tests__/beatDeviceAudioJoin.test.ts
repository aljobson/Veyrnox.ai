import { pickDeviceAudio } from '../src/lib/beatNative/deviceAudioImport';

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
    const decodePcm = jest.fn(async (_account: string, _project: string, _owner: string, _token: string, raw: unknown) => {
        const request = raw as { fromSeconds: number; toSeconds: number };
        const late = pieces++ >= (seconds === 190 ? 1 : 3) ? edges.late : 0;
        const asked = Math.round(request.fromSeconds * RATE), start = Math.max(0, asked - edges.early);
        const frames = Math.round(request.toSeconds * RATE) - start - edges.missing + late;
        const samples = new Float32Array(frames);
        for (let frame = edges.silent; frame < frames; frame++) samples[frame] = quiet(start + frame - late) ? 0 : at(loop, start + frame - late);
        const artifactId = `pcm-${pieces}`, uri = `file:///cache/${artifactId}.f32`;
        mockDisk.set(uri, new Uint8Array(samples.buffer));
        return { ok: true, artifactId, uri, kind: 'pcm', size: frames * 4, sampleRate: RATE, channels: 1, frames, encoding: 'f32le-interleaved',
            mixMode: 'web-average', segments: [{ offsetFrames: 0, timestampUs: Math.round(start / RATE * 1e6), frames }] };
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
