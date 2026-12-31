import { editorExportFailureDetail, editorExportUnasked, type EditorExportFailureDetail, type EditorExportStage } from './editorExportFailure';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { framesIn, type Timeline } from './nativeEditorModel';
import type { PcmArtifact } from './editorMedia/protocol';
import { FIRST_EXPORT_LIMITS, type EditorExportLimits } from './editorMedia/exportLimits';

type NativeResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string; readonly reason?: string; readonly errorNumber?: number };

export type WavArtifact = {
    readonly artifactId: string;
    readonly uri: string;
    readonly kind: 'wav';
    readonly size: number;
    readonly sampleRate: 48000;
    readonly channels: 1 | 2;
    readonly frames: number;
    readonly durationUs: number;
    readonly audioCodec: 'pcm-s16le';
};

export type EditorAudioExportResult = { readonly ok: true; readonly artifact: WavArtifact }
    | { readonly ok: false; readonly code: 'cancelled' | 'invalid-timeline' | 'native-media' | 'write-failed'; readonly nativeCode?: string; readonly detail?: EditorExportFailureDetail };

export type PcmSource = { readonly size: number; read(bytes: number): Promise<Uint8Array>; close(): void };
export type WaveFile = { readonly uri: string; write(bytes: Uint8Array): Promise<void>; /** Closes the file and gives its size. */ finish(): number; discard(): void };

export type EditorAudioExportDependencies = {
    prepareAudio(timeline: Timeline, signal: AbortSignal, progress: (value: number) => void): Promise<NativeResult<PcmArtifact>>;
    openMix(uri: string): PcmSource;
    createWave(): WaveFile;
    release(artifactId: string): Promise<void>;
};

export type EditorAudioExportRequest = {
    readonly timeline: Timeline;
    /** What the installed app can export. Without it, the first limits hold. */
    readonly limits?: EditorExportLimits;
    readonly signal?: AbortSignal;
    readonly onProgress?: (value: number) => void;
};

const ascii = (view: DataView, offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
};

const WAVE_HEADER_BYTES = 44;
/** One second of stereo sound. A long mix goes through in pieces, so it never has to fit in memory. */
const PIECE_BYTES = 48_000 * 2 * 4;

export function waveHeader(samples: number, channels: 1 | 2, sampleRate: 48000): Uint8Array {
    const output = new Uint8Array(WAVE_HEADER_BYTES), view = new DataView(output.buffer);
    ascii(view, 0, 'RIFF'); view.setUint32(4, WAVE_HEADER_BYTES - 8 + samples * 2, true); ascii(view, 8, 'WAVE');
    ascii(view, 12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
    ascii(view, 36, 'data'); view.setUint32(40, samples * 2, true);
    return output;
}

/** Converts a piece of the native 48 kHz float mix into 16-bit sound. */
export function pcm16(source: Uint8Array): Uint8Array {
    const samples = source.byteLength / 4, output = new Uint8Array(samples * 2);
    const input = new DataView(source.buffer, source.byteOffset, source.byteLength), view = new DataView(output.buffer);
    for (let index = 0; index < samples; index += 1) {
        const sample = Math.max(-1, Math.min(1, input.getFloat32(index * 4, true)));
        view.setInt16(index * 2, sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767), true);
    }
    return output;
}

export async function exportEditorWav(request: EditorAudioExportRequest, dependencies: EditorAudioExportDependencies): Promise<EditorAudioExportResult> {
    const durationFrames = framesIn(request.timeline);
    if (!Number.isSafeInteger(request.timeline.fps) || request.timeline.fps < 1 || request.timeline.fps > 60 || durationFrames < 1
        || durationFrames > request.timeline.fps * (request.limits ?? FIRST_EXPORT_LIMITS).seconds) return { ok: false, code: 'invalid-timeline' };
    if (request.signal?.aborted) return { ok: false, code: 'cancelled' };
    const controller = new AbortController(), abort = () => controller.abort();
    request.signal?.addEventListener('abort', abort, { once: true });
    let artifact: PcmArtifact | null = null, mix: PcmSource | null = null, wave: WaveFile | null = null, step: EditorExportStage = 'sound';
    const damaged: EditorAudioExportResult = { ok: false, code: 'write-failed',
        detail: editorExportFailureDetail('sound', { code: 'corrupt-media', reason: 'invalid-pcm-size' }) };
    try {
        request.onProgress?.(0);
        const prepared = await dependencies.prepareAudio(request.timeline, controller.signal,
            value => request.onProgress?.(Math.max(0, Math.min(.7, value * .7))));
        if (!prepared.ok) {
            if (controller.signal.aborted) return { ok: false, code: 'cancelled' };
            const shown = editorExportUnasked(prepared);
            return { ok: false, code: 'native-media', nativeCode: shown.code, detail: editorExportFailureDetail('sound', shown) };
        }
        artifact = prepared.value;
        if (controller.signal.aborted) return { ok: false, code: 'cancelled' };
        mix = dependencies.openMix(artifact.uri);
        if (mix.size < 1 || mix.size !== artifact.size || artifact.frames * artifact.channels * 4 !== mix.size) return damaged;
        step = 'write';
        wave = dependencies.createWave();
        await wave.write(waveHeader(mix.size / 4, artifact.channels, artifact.sampleRate));
        for (let done = 0; done < mix.size;) {
            const piece = await mix.read(Math.min(PIECE_BYTES, mix.size - done));
            if (controller.signal.aborted) return { ok: false, code: 'cancelled' };
            if (piece.byteLength === 0 || piece.byteLength % 4 !== 0) return damaged;
            await wave.write(pcm16(piece));
            if (controller.signal.aborted) return { ok: false, code: 'cancelled' };
            done += piece.byteLength;
            request.onProgress?.(.7 + .3 * Math.min(1, done / mix.size));
            // Reading and writing block, so let the screen draw the progress and take a tap on Cancel.
            await new Promise(resolve => setTimeout(resolve, 0));
            if (controller.signal.aborted) return { ok: false, code: 'cancelled' };
        }
        const size = wave.finish(), uri = wave.uri;
        wave = null;
        return { ok: true, artifact: { artifactId: `wav-${Date.now().toString(36)}`, uri, kind: 'wav', size,
            sampleRate: 48000, channels: artifact.channels, frames: artifact.frames,
            durationUs: Math.round(artifact.frames * 1_000_000 / 48000), audioCodec: 'pcm-s16le' } };
    } catch (error) {
        return controller.signal.aborted ? { ok: false, code: 'cancelled' } : { ok: false, code: 'write-failed', detail: editorExportFailureDetail(step, error) };
    } finally {
        request.signal?.removeEventListener('abort', abort);
        mix?.close(); wave?.discard();
        if (artifact) await dependencies.release(artifact.artifactId).catch(() => undefined);
    }
}

export const createAudioExportFileDependencies = (): Pick<EditorAudioExportDependencies, 'openMix' | 'createWave'> => ({
    openMix(uri) {
        const file = new File(uri), handle = file.open(FileMode.ReadOnly);
        return { size: file.size ?? 0, read: bytes => handle.readBytes(bytes), close: () => handle.close() };
    },
    createWave() {
        const directory = new Directory(Paths.cache, 'veyrnox-editor-exports');
        directory.create({ idempotent: true, intermediates: true });
        const file = new File(directory, `audio-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}.wav`);
        file.create({ overwrite: false });
        const handle = file.open(FileMode.WriteOnly);
        return { uri: file.uri, write: bytes => handle.writeBytes(bytes),
            finish: () => { handle.close(); return file.size ?? 0; },
            discard: () => { try { handle.close(); file.delete(); } catch { /* Cache sweep is the final guard. */ } } };
    },
});

export function releaseWavArtifact(artifact: WavArtifact) {
    try { const file = new File(artifact.uri); if (file.exists) file.delete(); } catch { /* Cache sweep is the final guard. */ }
}
