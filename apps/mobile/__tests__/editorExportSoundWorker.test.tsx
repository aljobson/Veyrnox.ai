/**
 * The phone has one sound worker, and it refuses a second job with `busy`. These tests run the real sound picture
 * reader, the real export sheet and the real exporters against a phone which keeps that rule.
 */
type MockJob = { token: string; stop(): void };
type MockPhone = {
    job: MockJob | null; log: string[]; busy: string[]; released: string[];
    /** How long a sound read takes, and how long the phone needs to notice that it was stopped. `null`: it never ends. */
    readMs: number | null; noticeMs: number | null; mixFails: boolean; drawMs: number;
    onMixed(): void; native: Record<string, unknown>; compositor: Record<string, unknown>;
    occupy(ms: number): void;
    /** Ends a read which never ends by itself, so that the next test starts with a free app. */
    end(): void;
};
/* eslint-disable no-var -- Jest hoists the mock factories above lexical declarations. */
var mockPhone: MockPhone;
var mockFiles: Map<string, Uint8Array>;
var mockCreateAsset = jest.fn().mockResolvedValue({});
/* eslint-enable no-var */

function mockCreatePhone(): MockPhone {
    let sequence = 0, wide = 1280, tall = 720, rate = 30, count = 0;
    const started = (what: string, token: string, stop: () => void) => {
        if (phone.job) { phone.busy.push(what); return false; }
        phone.log.push(what); phone.job = { token, stop }; return true;
    };
    const pcm = (frames: number, channels: number, extra: object = {}) => {
        const artifactId = `pcm-${++sequence}`, uri = `file:///cache/${artifactId}.f32le`, bytes = new Uint8Array(new Float32Array(frames * channels).fill(.5).buffer);
        mockFiles.set(uri, bytes);
        return { ok: true, artifactId, uri, kind: 'pcm', size: bytes.byteLength, sampleRate: 48000, channels, frames, encoding: 'f32le-interleaved', ...extra };
    };
    const phone: MockPhone = {
        job: null, log: [], busy: [], released: [], readMs: 50, noticeMs: 30, mixFails: false, drawMs: 0, onMixed: () => undefined, end: () => undefined,
        occupy(ms) { phone.job = { token: 'other', stop: () => undefined }; setTimeout(() => { phone.job = null; }, ms); },
        native: {
            capabilities: async () => ({ ok: true }), setOwner: async () => undefined, setProjectGeneration: async () => undefined,
            inspect: async () => ({ ok: false, code: 'invalid-input' }), sampleFrames: async () => ({ ok: false, code: 'invalid-input' }),
            decodePcm: (_account: string, _project: string, _owner: string, token: string) => new Promise(resolve => {
                const end = (value: object) => { phone.job = null; resolve(value); };
                const stop = () => { clearTimeout(timer); if (phone.noticeMs !== null) setTimeout(() => end({ ok: false, code: 'cancelled' }), phone.noticeMs); };
                let timer: ReturnType<typeof setTimeout> | undefined;
                if (!started('read', token, stop)) { resolve({ ok: false, code: 'busy' }); return; }
                phone.end = () => end({ ok: false, code: 'cancelled' });
                if (phone.readMs !== null) timer = setTimeout(() => end(pcm(480, 1, { mixMode: 'web-average', segments: [{ offsetFrames: 0, timestampUs: 0, frames: 480 }] })), phone.readMs);
            }),
            mixAudio: (_account: string, _project: string, _owner: string, token: string) => new Promise(resolve => {
                if (!started('mix', token, () => undefined)) { resolve({ ok: false, code: 'busy' }); return; }
                setTimeout(() => { phone.job = null; phone.onMixed(); resolve(phone.mixFails ? { ok: false, code: 'corrupt-media' } : pcm(480, 2)); }, 20);
            }),
            beginEncode: async (_account: string, _project: string, _owner: string, token: string, request: { width: number; height: number; fps: number }) => {
                if (!started('encode', token, () => { setTimeout(() => { phone.job = null; }, 20); })) return { ok: false, code: 'busy' };
                wide = request.width; tall = request.height; rate = request.fps; count = 0;
                return { ok: true, sessionId: `session-${++sequence}` };
            },
            appendFrameBatch: async (_account: string, _project: string, _owner: string, _token: string, _session: string, frames: unknown[]) => { count += frames.length; return { ok: true }; },
            finishEncode: async () => {
                phone.job = null; phone.log.push('finished');
                return { ok: true, artifactId: `mp4-${++sequence}`, uri: 'file:///cache/film.mp4', kind: 'mp4', size: 4096, width: wide, height: tall, fps: rate,
                    frames: count, durationUs: Math.round(count * 1_000_000 / rate), videoCodec: 'avc1', audioCodec: 'mp4a', audioSampleRate: 48000, audioChannels: 2 };
            },
            cancel: (_account: string, _project: string, _owner: string, token: string) => { if (phone.job?.token === token) phone.job.stop(); },
            cancelProject: async () => undefined,
            // A cancel and a release go through one queue on the phone, so the release answers after the cancel is done.
            release: async (_account: string, _project: string, artifactId: string) => { await new Promise(done => setTimeout(done, 20)); phone.released.push(artifactId); },
            addListener: () => ({ remove: () => undefined }), keepAwake: async () => undefined,
        },
        compositor: {
            capabilities: async () => ({ ok: true, platform: 'ios', protocolVersion: 2,
                features: jest.requireActual('../src/lib/editorLocalExport').CANONICAL_EDITOR_COMPOSITOR_CAPABILITIES }),
            renderFrame: async (_account: string, _project: string, _owner: string, _token: string, _plan: string, _sources: object,
                { width, height, index, timestampUs }: { width: number; height: number; index: number; timestampUs: number }) => {
                if (phone.drawMs) await new Promise(done => setTimeout(done, phone.drawMs));
                return { ok: true, version: 1, uri: `file:///cache/vx-frame-${index}.rgba`, index, timestampUs, byteLength: width * height * 4, width, height,
                    stride: width * 4, pixelFormat: 'rgba8', colorSpace: 'srgb' };
            },
            discardFrames: () => undefined,
        },
    };
    return phone;
}

jest.mock('../src/lib/editorMedia/native', () => {
    mockPhone = mockCreatePhone();
    // The app reads the module once, so each test gets a new phone behind the same module.
    const native = Object.fromEntries(Object.keys(mockPhone.native).map(name => [name, (...args: unknown[]) => (mockPhone.native[name] as (...values: unknown[]) => unknown)(...args)]));
    return { optionalEditorMediaModule: () => native };
});
jest.mock('expo-modules-core', () => ({ ...jest.requireActual('expo-modules-core'),
    requireOptionalNativeModule: (name: string) => name === 'VeyrnoxEditorCompositor' ? mockPhone.compositor : null }));
jest.mock('expo-file-system', () => {
    class File {
        uri: string;
        constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map(part => typeof part === 'string' ? part : part.uri).join('/'); }
        get exists() { return mockFiles.has(this.uri); }
        get size() { return mockFiles.get(this.uri)?.byteLength ?? 0; }
        async bytes() { return mockFiles.get(this.uri) ?? new Uint8Array(); }
        create() { mockFiles.set(this.uri, new Uint8Array()); }
        async write(bytes: Uint8Array) { mockFiles.set(this.uri, bytes); }
        open() {
            const uri = this.uri; let at = 0;
            const held = () => mockFiles.get(uri) ?? new Uint8Array();
            return {
                readBytes: async (count: number) => { const piece = held().slice(at, at + count); at += piece.length; return piece; },
                writeBytes: async (piece: Uint8Array) => { const all = new Uint8Array(held().length + piece.length); all.set(held()); all.set(piece, held().length); mockFiles.set(uri, all); },
                close: () => undefined,
            };
        }
        delete() { mockFiles.delete(this.uri); }
    }
    class Directory { uri: string; constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map(part => typeof part === 'string' ? part : part.uri).join('/'); } create() { /* nothing */ } }
    return { File, Directory, Paths: { cache: 'file:///cache', document: 'file:///documents' }, FileMode: {} };
});
jest.mock('../src/lib/editorExportSources', () => ({
    withEditorExportSources: async (_request: unknown, run: (sources: Record<string, string>) => Promise<unknown>) => ({ ok: true, value: await run({ m1: 'file:///documents/m1.mp4' }) }),
}));
jest.mock('../src/lib/editorMedia/artifacts', () => ({ editorMediaArtifacts: { release: async () => ({ ok: true, value: null }) } }));
jest.mock('../src/lib/editorFontFiles', () => ({ editorFontStore: { exportSources: () => ({}) } }));
jest.mock('../src/auth/sessionTask', () => ({ useSessionTask: () => () => ({ current: () => true }) }));
jest.mock('../src/components/editor/ExportFootagePreview', () => ({ ExportFootagePreview: () => null }));
jest.mock('../src/components/editor/SoftClipsNote', () => ({ SoftClipsNote: () => null }));
jest.mock('../src/lib/editorClipSize', () => ({ measureClip: async () => null }));
jest.mock('../src/lib/editorExportPreferences', () => ({ readPhoneExportResolution: async () => null, writePhoneExportResolution: async () => true }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ play: () => undefined }), VideoView: () => null }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: jest.fn() }));
jest.mock('expo-media-library', () => ({ Asset: { create: (...args: unknown[]) => mockCreateAsset(...args) }, requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }) }));

import { act, useState } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { LocalExportSheet } from '../src/components/editor/LocalExportSheet';
import { useEditorTimelineWaveforms } from '../src/components/editor/useEditorTimelineWaveforms';
import { editorMedia } from '../src/lib/editorMedia';
import type { Timeline } from '../src/lib/nativeEditorModel';

const projectId = '11111111-1111-4111-8111-111111111111', account = 'owner';
const clip = (id: string) => ({ id, mediaId: 'm1', start: 0, in: 0, len: 4, trackId: 'video-0' });
const timeline = { schemaVersion: 3, fps: 30, seq: 1, aspect: '16:9', background: '#000000', media: { m1: { id: 'm1', kind: 'video', frames: 90, hasAudio: true } },
    video: [clip('v1')], audio: [], text: [], tracks: [], markers: [] } as unknown as Timeline;
const canvas = { aspect_ratio: '16:9', frame_rate: 30 } as const, uris = { m1: 'file:///documents/m1.mp4' };
let root: Root, waves: Record<string, number[]>, saveDocument: () => void, reservation: number | null, onCancel: jest.Mock, onFinalize: jest.Mock;

/** The editor as far as it matters here: one document, its sound pictures and the export sheet. */
function Editor() {
    const [document, setDocument] = useState(timeline);
    // Every save gives the same content in a new object.
    saveDocument = () => setDocument(current => ({ ...current }));
    waves = useEditorTimelineWaveforms(projectId, document, uris);
    return <LocalExportSheet visible api={{ request: jest.fn() } as never} account={account} projectId={projectId} revision={7} timeline={document} canvas={canvas} localMediaUris={uris}
        onClose={jest.fn()} onCloud={jest.fn()} onPrepare={async () => 5} onCommit={async () => { mockPhone.log.push('reserved'); saveDocument(); return reservation; }}
        onBeginDelivery={async () => 7} onFinalize={onFinalize} onCancel={onCancel} />;
}
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label);
const says = (text: string) => root.container.queryAll(node => node.children.some(child => typeof child === 'string' && child.includes(text))).length > 0;
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const press = (label: string) => act(async () => { labelled(label)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
const open = () => act(async () => root.render(<Editor />));
const exportFilm = async () => { await press('720P'); await press('Export on this device'); };
const exportSound = async () => { await press('Audio Only'); await press('Export Audio'); };
/** What the sound worker did from the moment that the fee was reserved. */
const afterFee = () => mockPhone.log.slice(mockPhone.log.indexOf('reserved') + 1);

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); jest.clearAllMocks(); jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockPhone = mockCreatePhone(); mockFiles = new Map(); waves = {}; reservation = 7;
    onCancel = jest.fn(async () => true); onFinalize = jest.fn(async () => 7);
    await editorMedia.setOwner(account); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); mockPhone.end(); await jest.advanceTimersByTimeAsync(60_000); jest.useRealTimers(); jest.restoreAllMocks(); });

test('a paid film is exported while the sound picture is still being read', async () => {
    mockPhone.readMs = 5_000;
    await open(); await pass(10);
    expect(mockPhone.log).toEqual(['read']);
    await exportFilm(); await pass(3_000);
    expect(says('sound, busy')).toBe(false);
    expect(afterFee().slice(0, 3)).toEqual(['mix', 'encode', 'finished']);
    expect(mockCreateAsset).toHaveBeenCalledTimes(1);
    expect(onFinalize).toHaveBeenCalledTimes(1); expect(onCancel).not.toHaveBeenCalled();
});

test('the save which comes with the reservation starts no sound read before the export ends', async () => {
    await open(); await pass(200);
    expect(waves.v1).toHaveLength(64);
    await exportFilm(); await pass(3_000);
    expect(afterFee().slice(0, 3)).toEqual(['mix', 'encode', 'finished']);
    expect(mockPhone.busy).toEqual([]); expect(onCancel).not.toHaveBeenCalled();
});

test('a save between the sound mix and the film starts no sound read', async () => {
    await open(); await pass(200);
    mockPhone.onMixed = () => saveDocument();
    await exportFilm(); await pass(3_000);
    expect(afterFee().slice(0, 3)).toEqual(['mix', 'encode', 'finished']);
    expect(mockPhone.busy).toEqual([]); expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(onCancel).not.toHaveBeenCalled();
});

test('the film waits when another job has the worker after the sound mix', async () => {
    await open(); await pass(200);
    mockPhone.onMixed = () => mockPhone.occupy(700);
    await exportFilm(); await pass(3_000);
    expect(mockPhone.busy).toContain('encode');
    expect(mockCreateAsset).toHaveBeenCalledTimes(1); expect(onCancel).not.toHaveBeenCalled();
});

test.each([['film', exportFilm], ['sound', exportSound]])('Cancel works while the %s export waits for the worker, and the fee is returned once', async (_kind, start) => {
    mockPhone.readMs = null; mockPhone.noticeMs = null;
    await open(); await pass(10);
    await start(); await pass(500);
    expect(labelled('Cancel')).toHaveLength(1); expect(onCancel).not.toHaveBeenCalled();
    await press('Cancel'); await pass(200);
    expect(onCancel).toHaveBeenCalledTimes(1); expect(onFinalize).not.toHaveBeenCalled();
    expect(mockPhone.log).not.toContain('mix'); expect(says('Code:')).toBe(false);
    await pass(30_000);
    expect(onCancel).toHaveBeenCalledTimes(1); expect(mockPhone.log).not.toContain('mix');
});

test('Cancel works while the film waits after the sound mix, and the mixed sound is removed', async () => {
    await open(); await pass(200);
    mockPhone.onMixed = () => mockPhone.occupy(60_000);
    await exportFilm(); await pass(500);
    await press('Cancel'); await pass(200);
    expect(onCancel).toHaveBeenCalledTimes(1); expect(mockPhone.log).not.toContain('encode');
    expect(mockPhone.released).toHaveLength(2); expect(says('Code:')).toBe(false);
});

test.each([['film', exportFilm], ['sound', exportSound]])('the wait of the %s export ends with the message, and the fee is returned once', async (_kind, start) => {
    mockPhone.readMs = null; mockPhone.noticeMs = null;
    await open(); await pass(10);
    await start(); await pass(10_000);
    expect(says('Code:')).toBe(false); expect(onCancel).not.toHaveBeenCalled();
    await pass(10_000);
    expect(says('Code: sound, busy')).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1); expect(onFinalize).not.toHaveBeenCalled(); expect(mockCreateAsset).not.toHaveBeenCalled();
    await pass(30_000);
    expect(onCancel).toHaveBeenCalledTimes(1);
});

test('a real failure is not tried again: it gives its message at once and the fee is returned once', async () => {
    await open(); await pass(200);
    mockPhone.mixFails = true;
    await exportFilm(); await pass(100);
    expect(says('Code: sound, corrupt-media')).toBe(true);
    expect(mockPhone.log.filter(step => step === 'mix')).toHaveLength(1); expect(onCancel).toHaveBeenCalledTimes(1);
});

test('the sound is exported while the sound picture is still being read', async () => {
    mockPhone.readMs = 5_000;
    await open(); await pass(10);
    await exportSound(); await pass(1_000);
    expect(afterFee()[0]).toBe('mix'); expect(says('sound, busy')).toBe(false);
    expect(labelled('Share export')).toHaveLength(1); expect(onCancel).not.toHaveBeenCalled();
});

test('a sound picture which the export stopped is there after the export', async () => {
    mockPhone.readMs = 1_000;
    // The payment saves the document too, so the read which has just come back starts again.
    onFinalize.mockImplementation(async () => { await new Promise(done => setTimeout(done, 100)); saveDocument(); return 7; });
    await open(); await pass(10);
    await exportFilm(); await pass(500);
    expect(waves.v1).toBeUndefined(); expect(onFinalize).toHaveBeenCalledTimes(1);
    await pass(5_000);
    expect(waves.v1).toHaveLength(64);
});

test.each([
    ['failed', async () => { mockPhone.mixFails = true; await exportFilm(); await pass(500); }],
    ['was cancelled during the wait', async () => { mockPhone.noticeMs = 600; await exportFilm(); await pass(300); await press('Cancel'); }],
    ['was cancelled while it was drawn', async () => { mockPhone.drawMs = 300; await exportFilm(); await pass(500); expect(mockPhone.log).toContain('encode'); await press('Cancel'); }],
    ['got no fee', async () => { reservation = null; await exportFilm(); await pass(500); }],
])('the sound picture comes back after an export which %s', async (_end, run) => {
    mockPhone.readMs = 5_000;
    await open(); await pass(10);
    await run(); await pass(20_000);
    expect(mockPhone.log).not.toContain('finished');
    expect(waves.v1).toHaveLength(64);
});
