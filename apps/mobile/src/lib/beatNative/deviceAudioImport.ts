import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { getCacheUser, subscribeCacheUser } from '../appCache';
import { createEditorMediaClient } from '../editorMedia';
import { createAudioJoin, timedParts } from './audioJoin';
import {
    frameToSec,
    hasNonZeroSample,
    IMPORT_MAX_EMPTY_SCAN_SECONDS,
    IMPORT_MAX_FRAMES,
    IMPORT_MAX_SECONDS,
    IMPORT_OVERLAP_SECONDS,
    IMPORT_PIECE_SECONDS,
    IMPORT_SAMPLE_RATE,
    isSynthesizedEmptyWindow,
    planTrackBounds,
    resolveStructuralOrigin,
    type StructuralOrigin,
    usToFrame,
    validateTimingSegments,
} from './deviceAudioTiming';
import { putBeatTake, removeUnusedTake, takeAsset, type AudioTake, type TakeAsset } from './takeShared';

const AUDIO_TYPES = [
    'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave',
    'audio/mp4', 'audio/x-m4a', 'audio/aac',
];

// The media reader only opens files in the account's own folder for this song, so the picked copy moves there first.
const IMPORT_PREFIX = 'beat-import-';
const EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'mp4', 'aac']);
const EXTENSION_BY_TYPE = new Map([
    ['audio/mpeg', 'mp3'], ['audio/wav', 'wav'], ['audio/x-wav', 'wav'], ['audio/wave', 'wav'],
    ['audio/mp4', 'm4a'], ['audio/x-m4a', 'm4a'], ['audio/aac', 'aac'],
]);
const importsInProgress = new Set<string>();

export type DeviceAudioImportSession = {
    owner?: string | null;
    isCurrent?: () => boolean;
    signal?: AbortSignal;
};

/**
 * `skippedLead` is true when no playable audio existed in the first 10 minutes and import started at the first structural audio.
 * `cut` is true when audio extended beyond 10 minutes from the chosen start and the tail was trimmed.
 */
export type DeviceAudioImport = {
    asset: TakeAsset;
    takeId: string;
    cut: boolean;
    skippedLead: boolean;
    owner: string;
};

/** No room and a failed save are not the file's fault, so they get their own message. */
const storageError = (cause?: unknown) => new Error('device_audio_storage', { cause });
const readerError = (code: string) => code === 'cancelled' ? new Error('account_changed')
    : ['disk-full', 'write-failed', 'work-limit'].includes(code) ? storageError(code) : new Error('device_audio_invalid');

const titleOf = (name: string) => name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Imported audio';

const fileNameOf = (uri: string) => uri.split('/').pop() ?? '';

/** The person's file name never reaches the path. Only a known extension is kept, because the reader needs it. */
function importFileName(name: string, mimeType?: string) {
    const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? '';
    return `${IMPORT_PREFIX}${crypto.randomUUID()}.${EXTENSIONS.has(extension) ? extension : EXTENSION_BY_TYPE.get(mimeType ?? '') ?? 'mp3'}`;
}

const remove = (file: File) => { try { if (file.exists) file.delete(); } catch { /* The next import tries again. */ } };

/** An import that the phone stopped halfway can leave its file behind. Only our own names are removed. */
function removeLeftovers(directory: Directory) {
    try {
        for (const entry of directory.list()) {
            const name = fileNameOf(entry.uri);
            if (entry instanceof File && name.startsWith(IMPORT_PREFIX) && !importsInProgress.has(name)) remove(entry);
        }
    } catch { /* Leftovers must not stop a new import. */ }
}

/** The reader writes little-endian floats, the same order as every supported phone, so the bytes are used as they are. */
function readFloat32(bytes: Uint8Array, expectedFrames: number) {
    if (bytes.byteLength !== expectedFrames * 4) throw new Error('device_audio_invalid');
    const aligned = bytes.byteOffset % 4 ? bytes.slice() : bytes;
    const result = new Float32Array(aligned.buffer, aligned.byteOffset, expectedFrames);
    for (let index = 0; index < result.length; index++) if (!Number.isFinite(result[index])) throw new Error('device_audio_invalid');
    return result;
}

/** Pick an audio file, decode it to the editor's durable mono take format, and return a playable asset. */
export async function pickDeviceAudio(beatId: string, session?: DeviceAudioImportSession): Promise<DeviceAudioImport | null> {
    const ownerFromSession = !!session && 'owner' in session;
    const startedWithCacheUser = getCacheUser() ?? null;
    const originOwner = ownerFromSession ? (session.owner ?? null) : startedWithCacheUser;
    if (!originOwner) throw new Error('account_required');

    const controller = new AbortController();
    let ownerSwitched = false;
    const onExternalAbort = () => controller.abort();
    if (session?.signal) {
        if (session.signal.aborted) controller.abort();
        else session.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const unsubscribeUser = typeof subscribeCacheUser === 'function'
        ? subscribeCacheUser(() => { ownerSwitched = true; controller.abort(); })
        : undefined;

    const isCurrent = () => {
        if (ownerSwitched || controller.signal.aborted) return false;
        if (session?.isCurrent && !session.isCurrent()) return false;
        if (startedWithCacheUser !== null && getCacheUser() !== startedWithCacheUser) return false;
        if (!ownerFromSession && getCacheUser() !== originOwner) return false;
        return true;
    };

    const assertCurrent = () => {
        if (!isCurrent()) throw new Error('account_changed');
    };

    let source: File | null = null;
    let input: File | null = null;
    let fileName: string | null = null;
    let media: ReturnType<typeof createEditorMediaClient> | null = null;
    let savedTakeId: string | null = null;

    try {
        assertCurrent();
        const picked = await DocumentPicker.getDocumentAsync({ type: AUDIO_TYPES, copyToCacheDirectory: true, multiple: false });
        if (picked.canceled || !picked.assets?.[0]) {
            assertCurrent();
            return null;
        }
        const selected = picked.assets[0];
        source = new File(selected.uri);
        assertCurrent();

        media = createEditorMediaClient();
        fileName = importFileName(selected.name, selected.mimeType);
        importsInProgress.add(fileName);

        await media.setOwner(originOwner);
        assertCurrent();
        const capability = await media.capabilities();
        assertCurrent();
        if (!capability.available || !capability.operations.inspect || !capability.operations.decodePcm) throw new Error('device_audio_unavailable');

        const directory = new Directory(Paths.cache, 'veyrnox-editor-media', originOwner, beatId);
        try { directory.create({ intermediates: true, idempotent: true }); } catch (error) { throw storageError(error); }
        removeLeftovers(directory);
        input = new File(directory, fileName);
        const inputUri = input.uri;
        assertCurrent();
        try { await source.move(input); } catch (error) { assertCurrent(); throw storageError(error); }
        assertCurrent();

        const inspected = await media.inspect(beatId, inputUri, undefined, controller.signal);
        assertCurrent();
        if (!inspected.ok) throw readerError(inspected.code);
        if (!inspected.value.hasAudio) throw new Error('device_audio_invalid');

        const bounds = planTrackBounds(inspected.value, IMPORT_SAMPLE_RATE);
        if (!bounds) throw new Error('device_audio_invalid');

        let origin: StructuralOrigin | null = null;
        let join: ReturnType<typeof createAudioJoin> | null = null;
        let from = frameToSec(bounds.trackStartFrame, IMPORT_SAMPLE_RATE);
        const fileEndSec = frameToSec(bounds.fileEndFrame, IMPORT_SAMPLE_RATE);
        const maxScanEndSec = Math.min(fileEndSec, from + IMPORT_MAX_EMPTY_SCAN_SECONDS);

        for (;;) {
            const limitSec = origin ? frameToSec(origin.windowEndFrame, IMPORT_SAMPLE_RATE) : maxScanEndSec;
            if (!(from < limitSec)) break;
            assertCurrent();
            const to = Math.min(limitSec, from + IMPORT_PIECE_SECONDS);
            const decoded = await media.decodePcm(beatId, {
                uri: inputUri, fromSeconds: from, toSeconds: to,
                sampleRate: IMPORT_SAMPLE_RATE, channels: 1, mixMode: 'web-average',
            }, undefined, controller.signal);
            if (!isCurrent()) {
                if (decoded.ok) await media.release(beatId, decoded.value.artifactId).catch(() => undefined);
                throw new Error('account_changed');
            }
            if (!decoded.ok) throw readerError(decoded.code);
            try {
                const rawBytes = await new File(decoded.value.uri).bytes();
                assertCurrent();
                const samples = readFloat32(rawBytes, decoded.value.frames);
                const segments = decoded.value.segments;
                if (!validateTimingSegments(segments, samples.length)) throw new Error('device_audio_invalid');
                if (!origin) {
                    if (isSynthesizedEmptyWindow(samples, segments, from, to, IMPORT_SAMPLE_RATE)) {
                        if (to >= limitSec) break;
                        from = from >= IMPORT_MAX_SECONDS ? to : Math.max(from + 1, to - IMPORT_OVERLAP_SECONDS);
                        continue;
                    }
                    const firstMediaFrame = Math.max(bounds.trackStartFrame, usToFrame(segments[0].timestampUs, IMPORT_SAMPLE_RATE));
                    origin = resolveStructuralOrigin(firstMediaFrame, bounds.fileEndFrame, IMPORT_MAX_FRAMES);
                    join = createAudioJoin(origin.totalFrames);
                }
                for (const part of timedParts(samples, segments, origin.originFrame, IMPORT_SAMPLE_RATE)) join!.add(part);
            } finally {
                await media.release(beatId, decoded.value.artifactId).catch(() => undefined);
            }
            const nextLimitSec = frameToSec(origin.windowEndFrame, IMPORT_SAMPLE_RATE);
            if (to >= nextLimitSec) break;
            from = to - IMPORT_OVERLAP_SECONDS;
        }

        assertCurrent();
        const samples = join?.finish();
        if (!origin || !samples || !samples.length || !hasNonZeroSample(samples)) throw new Error('device_audio_invalid');

        const id = crypto.randomUUID();
        const row: AudioTake = {
            id, beatId, label: titleOf(selected.name), sampleRate: IMPORT_SAMPLE_RATE, samples,
            length: samples.length, createdAt: Date.now(), state: 'committed',
        };
        assertCurrent();
        try {
            await putBeatTake(row, () => { assertCurrent(); });
            savedTakeId = id;
        } catch (error) {
            if ((error as Error)?.message === 'account_changed' || !isCurrent()) throw new Error('account_changed');
            throw storageError(error);
        }
        if (!isCurrent()) {
            if (typeof removeUnusedTake === 'function') await removeUnusedTake(id, beatId, undefined, originOwner).catch(() => undefined);
            savedTakeId = null;
            throw new Error('account_changed');
        }
        return { asset: takeAsset(row), takeId: id, cut: origin.cut, skippedLead: origin.skippedLead, owner: originOwner };
    } catch (error) {
        if (!isCurrent()) {
            if (savedTakeId && typeof removeUnusedTake === 'function') {
                await removeUnusedTake(savedTakeId, beatId, undefined, originOwner).catch(() => undefined);
            }
            throw new Error('account_changed');
        }
        throw error;
    } finally {
        unsubscribeUser?.();
        session?.signal?.removeEventListener('abort', onExternalAbort);
        media?.close();
        // `source` follows the move, so this covers a file that was never moved as well.
        if (source) remove(source);
        if (input) remove(input);
        if (fileName) importsInProgress.delete(fileName);
    }
}
