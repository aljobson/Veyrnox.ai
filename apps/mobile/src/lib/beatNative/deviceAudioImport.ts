import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { getCacheUser } from '../appCache';
import { createEditorMediaClient } from '../editorMedia';
import { createAudioJoin, hasSound, timedParts, type TimedSegment } from './audioJoin';
import { putBeatTake, takeAsset, type AudioTake, type TakeAsset } from './takeShared';

const SAMPLE_RATE = 48_000;
/** The reader gives at most 30 seconds at a time, and can add up to a packet to what was asked for. */
const PIECE_SECONDS = 29;
/** Neighbouring pieces share this much, so that a join never lies at the edge of a piece. */
const OVERLAP_SECONDS = 1;
const MAX_SECONDS = 600;
/** A sound that starts later than this has an empty part in front. Less is the delay of an encoder and stays. */
const LATE_START_SECONDS = 0.25;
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

/** `cut` is true when the file was longer than the limit and only its start was read. */
export type DeviceAudioImport = { asset: TakeAsset; takeId: string; cut: boolean };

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

/**
 * When the sound of a piece starts, in seconds of the file, or null without sound. For a range without any sound the
 * reader gives one run of zeros as long as the range; real sound, also when it is silent, comes in many small buffers.
 */
function soundStart(samples: Float32Array, segments: readonly TimedSegment[]) {
    if (segments.length === 1 && samples.length > SAMPLE_RATE && !hasSound(samples)) return null;
    return segments[0].timestampUs / 1_000_000;
}

/** Pick an audio file, decode it to the editor's durable mono take format, and return a playable asset. */
export async function pickDeviceAudio(beatId: string): Promise<DeviceAudioImport | null> {
    const picked = await DocumentPicker.getDocumentAsync({ type: AUDIO_TYPES, copyToCacheDirectory: true, multiple: false });
    if (picked.canceled || !picked.assets?.[0]) return null;
    const selected = picked.assets[0];
    const source = new File(selected.uri);
    const owner = getCacheUser();
    if (!owner) { remove(source); throw new Error('account_required'); }

    const media = createEditorMediaClient();
    const fileName = importFileName(selected.name, selected.mimeType);
    let input: File | null = null;
    importsInProgress.add(fileName);
    try {
        await media.setOwner(owner);
        const capability = await media.capabilities();
        if (!capability.available || !capability.operations.inspect || !capability.operations.decodePcm) throw new Error('device_audio_unavailable');
        if (owner !== getCacheUser()) throw new Error('account_changed');
        const directory = new Directory(Paths.cache, 'veyrnox-editor-media', owner, beatId);
        try { directory.create({ intermediates: true, idempotent: true }); } catch (error) { throw storageError(error); }
        removeLeftovers(directory);
        input = new File(directory, fileName);
        const inputUri = input.uri;
        try { await source.move(input); } catch (error) { throw storageError(error); }
        const inspected = await media.inspect(beatId, inputUri);
        if (!inspected.ok) throw readerError(inspected.code);
        if (!inspected.value.hasAudio) throw new Error('device_audio_invalid');
        // The reader's times count from the start of the file, and a sound track may start later than that.
        let startSec = (inspected.value.audioStartUs ?? 0) / 1_000_000;
        const fileEndSec = inspected.value.audioDurationUs === undefined ? inspected.value.durationUs / 1_000_000
            : startSec + inspected.value.audioDurationUs / 1_000_000;
        if (!(fileEndSec > startSec)) throw new Error('device_audio_invalid');
        const endSec = () => Math.min(fileEndSec, startSec + MAX_SECONDS);

        let join: ReturnType<typeof createAudioJoin> | null = null;
        // Until the first sound is found, only the end of the file is the limit.
        for (let from = startSec, to = from; to < (join ? endSec() : fileEndSec); from = to - OVERLAP_SECONDS) {
            if (owner !== getCacheUser()) throw new Error('account_changed');
            to = Math.min(join ? endSec() : fileEndSec, from + PIECE_SECONDS);
            const decoded = await media.decodePcm(beatId, {
                uri: inputUri, fromSeconds: from, toSeconds: to,
                sampleRate: SAMPLE_RATE, channels: 1, mixMode: 'web-average',
            });
            if (!decoded.ok) throw readerError(decoded.code);
            try {
                const samples = readFloat32(await new File(decoded.value.uri).bytes(), decoded.value.frames);
                const segments = decoded.value.segments ?? [{ offsetFrames: 0, timestampUs: Math.round(from * 1_000_000), frames: samples.length }];
                if (!join) {
                    const first = soundStart(samples, segments);
                    if (first === null) continue;
                    // Some files count the empty part in front as sound, so the first sound itself decides.
                    if (first - startSec > LATE_START_SECONDS) startSec = first;
                    join = createAudioJoin(Math.max(1, Math.round((endSec() - startSec) * SAMPLE_RATE)));
                }
                for (const part of timedParts(samples, segments, startSec, SAMPLE_RATE)) join.add(part);
            } finally {
                await media.release(beatId, decoded.value.artifactId);
            }
        }
        const samples = join?.finish();
        if (!samples || !hasSound(samples)) throw new Error('device_audio_invalid');
        const id = crypto.randomUUID();
        const row: AudioTake = {
            id, beatId, label: titleOf(selected.name), sampleRate: SAMPLE_RATE, samples,
            length: samples.length, createdAt: Date.now(), state: 'committed',
        };
        if (owner !== getCacheUser()) throw new Error('account_changed');
        try { await putBeatTake(row, () => { if (owner !== getCacheUser()) throw new Error('account_changed'); }); }
        catch (error) { throw owner !== getCacheUser() ? new Error('account_changed') : storageError(error); }
        return { asset: takeAsset(row), takeId: id, cut: fileEndSec - startSec > MAX_SECONDS };
    } finally {
        media.close();
        // `source` follows the move, so this covers a file that was never moved as well.
        remove(source);
        if (input) remove(input);
        importsInProgress.delete(fileName);
    }
}
