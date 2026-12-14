import { pickDeviceAudio } from '../src/lib/beatNative/deviceAudioImport';

const RATE = 48_000;
const owner = '11111111-1111-4111-8111-111111111111';
const song = '22222222-2222-4222-8222-222222222222';
const folder = `file:///cache/veyrnox-editor-media/${owner}/${song}`;
const pickedUri = 'file:///cache/DocumentPicker/AB12.bin';
const IMPORT_FILE = /^beat-import-[\da-f-]{36}\.(mp3|wav|m4a|mp4|aac)$/;

const mockDisk = new Map<string, Uint8Array>();
const mockRows: { label: string; length: number; beatId: string; samples: Float32Array }[] = [];
let mockOwner: string | null = owner;
let mockPicked: unknown;
let mockMoveFails = false, mockSaveFails = false;
let mockMedia: Record<string, jest.Mock>;

const mockUriOf = (parts: unknown[]) => parts.map((part, index) => {
    const value = typeof part === 'string' ? part : (part as { uri: string }).uri;
    return index ? value.replace(/^\/+|\/+$/g, '') : value.replace(/\/+$/g, '');
}).join('/');

jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner }));
const mockTypes: string[][] = [];
jest.mock('expo-document-picker', () => ({ getDocumentAsync: async (options: { type: string[] }) => { mockTypes.push(options.type); return mockPicked; } }));
jest.mock('../src/lib/editorMedia', () => ({ createEditorMediaClient: () => mockMedia }));
jest.mock('../src/lib/beatNative/takeShared', () => ({
    putBeatTake: async (row: never, check: () => void) => { check(); if (mockSaveFails) throw new Error('take_storage_full'); mockRows.push(row); return row; },
    takeAsset: (row: { id: string; label: string; length: number; sampleRate: number }) => ({
        source: 'take', ref: row.id, name: row.label, durationSec: row.length / row.sampleRate,
    }),
}));
jest.mock('expo-file-system', () => {
    class File {
        uri: string;
        constructor(...parts: unknown[]) { this.uri = mockUriOf(parts); }
        get exists() { return mockDisk.has(this.uri); }
        delete() { if (!mockDisk.delete(this.uri)) throw new Error('missing'); }
        async bytes() { return mockDisk.get(this.uri)!; }
        async move(target: File) {
            const bytes = mockDisk.get(this.uri);
            if (mockMoveFails || !bytes) throw new Error('missing');
            mockDisk.delete(this.uri); mockDisk.set(target.uri, bytes); this.uri = target.uri;
        }
    }
    class Directory {
        uri: string;
        constructor(...parts: unknown[]) { this.uri = mockUriOf(parts); }
        create() { /* Folders are implied by the file paths. */ }
        list() {
            return [...mockDisk.keys()].filter(uri => uri.startsWith(`${this.uri}/`) && !uri.slice(this.uri.length + 1).includes('/'))
                .map(uri => new File(uri));
        }
    }
    return { Directory, File, Paths: { cache: 'file:///cache' } };
});

/** Like the phone's reader: only a file that exists in this account's folder for this song can be opened. */
const readable = (uri: string) => uri.startsWith(`${folder}/`) && mockDisk.has(uri);
const seen: string[] = [];
const ranges: [number, number][] = [];

function reader(seconds: number) {
    let count = 0;
    return {
        setOwner: jest.fn(async () => undefined),
        capabilities: jest.fn(async () => ({ available: true, operations: { inspect: true, decodePcm: true } })),
        inspect: jest.fn(async (_song: string, uri: string) => {
            seen.push(uri);
            return readable(uri) ? { ok: true, value: { hasAudio: true, durationUs: seconds * 1e6, audioDurationUs: seconds * 1e6 } }
                : { ok: false, code: 'invalid-input' };
        }),
        decodePcm: jest.fn(async (_song: string, request: { uri: string; fromSeconds: number; toSeconds: number }) => {
            seen.push(request.uri); ranges.push([request.fromSeconds, request.toSeconds]);
            if (!readable(request.uri)) return { ok: false, code: 'invalid-input' };
            const frames = Math.round((request.toSeconds - request.fromSeconds) * RATE), part = ++count;
            const uri = `${folder}/vx-pcm-${part}/audio.f32le`;
            mockDisk.set(uri, new Uint8Array(new Float32Array(frames).fill(part / 10).buffer));
            return { ok: true, value: { uri, frames, artifactId: `vx-pcm-${part}` } };
        }),
        release: jest.fn(async (_song: string, id: string) => { mockDisk.delete(`${folder}/${id}/audio.f32le`); }),
        close: jest.fn(),
    };
}
const pick = (name: string, mimeType?: string) => {
    mockDisk.set(pickedUri, new Uint8Array([1]));
    mockPicked = { canceled: false, assets: [{ uri: pickedUri, name, mimeType }] };
};
const files = () => [...mockDisk.keys()];

beforeEach(() => {
    mockDisk.clear(); mockRows.length = seen.length = ranges.length = 0;
    mockMoveFails = mockSaveFails = false; mockOwner = owner; mockMedia = reader(1); pick('Morning tone.wav', 'audio/wav');
});

test.each([['Morning tone.mp3', 'audio/mpeg', 'mp3'], ['Morning tone.wav', 'audio/wav', 'wav'], ['Morning tone.M4A', 'audio/mp4', 'm4a']])(
    '%s is read from the song folder and becomes a take', async (name, type, extension) => {
        pick(name, type);
        const result = await pickDeviceAudio(song);
        expect(result?.asset).toMatchObject({ name: 'Morning tone', durationSec: 1 });
        expect(mockRows).toHaveLength(1);
        expect(seen).toHaveLength(2);
        for (const uri of seen) {
            expect(uri.startsWith(`${folder}/`)).toBe(true);
            expect(uri.slice(folder.length + 1)).toMatch(IMPORT_FILE);
            expect(uri.endsWith(`.${extension}`)).toBe(true);
        }
    });

test.each([
    ['../x.mp3', 'audio/mpeg', 'mp3', '../x'],
    ['🎸 riff%2F..%2F.wav', 'audio/wav', 'wav', '🎸 riff%2F..%2F'],
    ['no extension', 'audio/x-m4a', 'm4a', 'no extension'],
    ['song.mp3/../../y.sh', 'audio/aac', 'aac', 'song.mp3/../../y'],
    ['nothing known', undefined, 'mp3', 'nothing known'],
])('the name %s never reaches the path', async (name, type, extension, title) => {
    pick(name, type);
    const result = await pickDeviceAudio(song);
    expect(result?.asset.name).toBe(title);
    const used = seen[0].slice(folder.length + 1);
    expect(used).toMatch(IMPORT_FILE);
    expect(used.endsWith(`.${extension}`)).toBe(true);
});

test('a 65 second file is joined from three pieces in order', async () => {
    mockMedia = reader(65);
    const result = await pickDeviceAudio(song);
    expect(ranges).toEqual([[0, 29], [28, 57], [56, 65]]);
    expect(result?.asset.durationSec).toBe(65);
    const samples = mockRows[0].samples;
    expect(samples).toHaveLength(65 * RATE);
    for (const [second, value] of [[0, .1], [28.4, .1], [28.6, .2], [56.4, .2], [56.6, .3], [64.9, .3]]) {
        expect(samples[Math.round(second * RATE)]).toBeCloseTo(value, 5);
    }
    expect(files()).toEqual([]);
});

describe('the copy is removed', () => {
    const other = [`${folder}/vx-frame-1.jpg`, `file:///cache/veyrnox-editor-media/${owner}/other-song/beat-import-1.mp3`, 'file:///cache/keep.mp3'];
    beforeEach(() => other.forEach(uri => mockDisk.set(uri, new Uint8Array([1]))));
    const onlyOthers = () => expect(files().sort()).toEqual([...other].sort());

    test('after success', async () => { await pickDeviceAudio(song); onlyOthers(); });

    test('when the file cannot be opened', async () => {
        mockMedia.inspect = jest.fn(async () => { expect(files().some(uri => uri.startsWith(`${folder}/beat-import-`))).toBe(true); return { ok: false, code: 'corrupt-media' }; });
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_invalid'); onlyOthers();
    });

    test('when the sound cannot be read', async () => {
        mockMedia.decodePcm = jest.fn(async () => ({ ok: false, code: 'corrupt-media' }));
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_invalid'); onlyOthers();
    });

    test('when the account changes while reading', async () => {
        const decode = mockMedia.decodePcm;
        mockMedia.decodePcm = jest.fn(async (...args) => { const value = await decode(...args); mockOwner = 'someone-else'; return value; });
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_changed');
        expect(mockRows).toHaveLength(0); onlyOthers();
    });

    test.each(['corrupt-media', 'invalid-input', 'disk-full', 'cancelled'])('when signing out makes the reader fail with %s', async code => {
        mockMedia.decodePcm = jest.fn(async () => { mockOwner = null; return { ok: false, code }; });
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_changed');
        expect(mockRows).toHaveLength(0); onlyOthers();
    });

    test('when signing out makes opening the file fail', async () => {
        mockMedia.inspect = jest.fn(async () => { mockOwner = null; return { ok: false, code: 'invalid-input' }; });
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_changed'); onlyOthers();
    });

    test('when signing out takes away the sound that was read', async () => {
        const decode = mockMedia.decodePcm;
        mockMedia.decodePcm = jest.fn(async (...args) => {
            const result = await decode(...args); mockOwner = null;
            return { ...result, value: { ...result.value, frames: result.value.frames + 1 } };
        });
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_changed'); onlyOthers();
    });

    test('when the account changes before the file is moved', async () => {
        mockMedia.setOwner = jest.fn(async () => { mockOwner = 'someone-else'; });
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_changed');
        expect(mockMedia.inspect).not.toHaveBeenCalled(); onlyOthers();
    });

    test('when this phone cannot read sound', async () => {
        mockMedia.capabilities = jest.fn(async () => ({ available: false, operations: {} }));
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_unavailable'); onlyOthers();
    });

    test('when nobody is signed in', async () => {
        mockOwner = null;
        await expect(pickDeviceAudio(song)).rejects.toThrow('account_required'); onlyOthers();
    });

    test('at the next import, when the last one was stopped halfway', async () => {
        mockDisk.set(`${folder}/beat-import-left-behind.mp3`, new Uint8Array([1]));
        await pickDeviceAudio(song); onlyOthers();
    });
});

describe('no room on the phone is not the fault of the file', () => {
    const storage = async () => {
        await expect(pickDeviceAudio(song)).rejects.toThrow('device_audio_storage');
        expect(mockRows).toHaveLength(0); expect(files()).toEqual([]);
    };
    test.each(['disk-full', 'write-failed'])('%s while opening', async code => {
        mockMedia.inspect = jest.fn(async () => ({ ok: false, code })); await storage();
    });
    test.each(['disk-full', 'write-failed'])('%s while reading', async code => {
        mockMedia.decodePcm = jest.fn(async () => ({ ok: false, code })); await storage();
    });
    test('the copy cannot be moved', async () => { mockMoveFails = true; await storage(); });
    test('the sound cannot be saved', async () => { mockSaveFails = true; await storage(); });
});

test.each([[600, false], [601, true]])('a %s second file: cut is %s', async (seconds, cut) => {
    mockMedia = reader(seconds);
    const result = await pickDeviceAudio(song);
    expect(result).toMatchObject({ cut, asset: { durationSec: 600 } });
});

test.each(['constructor', 'toString', '__proto__'])('the file type %s is only an unknown type', async type => {
    pick('no extension', type);
    await pickDeviceAudio(song);
    expect(seen[0].endsWith('.mp3')).toBe(true);
});

test('two imports at once do not remove each other', async () => {
    const decode = mockMedia.decodePcm;
    let second: Promise<unknown> | undefined;
    mockMedia.decodePcm = jest.fn(async (...args) => {
        if (!second) { pick('Second.mp3', 'audio/mpeg'); second = pickDeviceAudio(song); await second; }
        return decode(...args);
    });
    await pickDeviceAudio(song);
    expect(mockRows.map(row => row.label)).toEqual(['Second', 'Morning tone']);
    expect(files()).toEqual([]);
});

test('the picker and the message name the same file types, without OGG', async () => {
    await pickDeviceAudio(song);
    expect(mockTypes.at(-1)).not.toContain('audio/ogg');
    expect(mockTypes.at(-1)).toEqual(expect.arrayContaining(['audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/aac']));
});

test('closing the file picker creates nothing', async () => {
    mockDisk.clear(); mockPicked = { canceled: true, assets: null };
    await expect(pickDeviceAudio(song)).resolves.toBeNull();
    expect(files()).toEqual([]); expect(mockMedia.setOwner).not.toHaveBeenCalled();
});
