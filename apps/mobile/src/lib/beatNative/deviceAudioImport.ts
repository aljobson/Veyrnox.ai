import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { getCacheUser } from '../appCache';
import { createEditorMediaClient } from '../editorMedia';
import { putBeatTake, takeAsset, type AudioTake, type TakeAsset } from './takeShared';

const SAMPLE_RATE = 48_000;
const CHUNK_SECONDS = 30;
const MAX_SECONDS = 600;
const AUDIO_TYPES = [
    'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave',
    'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg',
];

// The media reader only opens files in the account's own folder for this song, so the picked copy moves there first.
const IMPORT_PREFIX = 'beat-import-';
const EXTENSIONS = new Set(['mp3', 'wav', 'm4a', 'mp4', 'aac', 'ogg']);
const EXTENSION_BY_TYPE = new Map([
    ['audio/mpeg', 'mp3'], ['audio/wav', 'wav'], ['audio/x-wav', 'wav'], ['audio/wave', 'wav'],
    ['audio/mp4', 'm4a'], ['audio/x-m4a', 'm4a'], ['audio/aac', 'aac'], ['audio/ogg', 'ogg'],
]);
const importsInProgress = new Set<string>();

/** `cut` is true when the file was longer than the limit and only its start was read. */
export type DeviceAudioImport = { asset: TakeAsset; takeId: string; cut: boolean };

/** No room and a failed save are not the file's fault, so they get their own message. */
const storageError = (cause?: unknown) => new Error('device_audio_storage', { cause });
const readerError = (code: string) => code === 'cancelled' ? new Error('account_changed')
    : code === 'disk-full' || code === 'write-failed' ? storageError(code) : new Error('device_audio_invalid');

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

function readFloat32(bytes: Uint8Array, expectedFrames: number) {
    if (bytes.byteLength !== expectedFrames * 4) throw new Error('device_audio_invalid');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const result = new Float32Array(expectedFrames);
    for (let index = 0; index < result.length; index++) {
        const value = view.getFloat32(index * 4, true);
        if (!Number.isFinite(value)) throw new Error('device_audio_invalid');
        result[index] = value;
    }
    return result;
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
        const sourceSec = (inspected.value.audioDurationUs ?? inspected.value.durationUs) / 1_000_000;
        const durationSec = Math.min(MAX_SECONDS, sourceSec);
        if (!(durationSec > 0)) throw new Error('device_audio_invalid');

        const chunks: Float32Array[] = [];
        let totalFrames = 0;
        for (let from = 0; from < durationSec; from += CHUNK_SECONDS) {
            if (owner !== getCacheUser()) throw new Error('account_changed');
            const to = Math.min(durationSec, from + CHUNK_SECONDS);
            const decoded = await media.decodePcm(beatId, {
                uri: inputUri, fromSeconds: from, toSeconds: to,
                sampleRate: SAMPLE_RATE, channels: 1, mixMode: 'web-average',
            });
            if (!decoded.ok) throw readerError(decoded.code);
            try {
                const bytes = await new File(decoded.value.uri).bytes();
                const chunk = readFloat32(bytes, decoded.value.frames);
                chunks.push(chunk); totalFrames += chunk.length;
            } finally {
                await media.release(beatId, decoded.value.artifactId);
            }
        }
        if (!totalFrames) throw new Error('device_audio_invalid');
        const samples = new Float32Array(totalFrames);
        let offset = 0;
        for (const chunk of chunks) { samples.set(chunk, offset); offset += chunk.length; }
        const id = crypto.randomUUID();
        const row: AudioTake = {
            id, beatId, label: titleOf(selected.name), sampleRate: SAMPLE_RATE, samples,
            length: samples.length, createdAt: Date.now(), state: 'committed',
        };
        if (owner !== getCacheUser()) throw new Error('account_changed');
        try { await putBeatTake(row, () => { if (owner !== getCacheUser()) throw new Error('account_changed'); }); }
        catch (error) { throw owner !== getCacheUser() ? new Error('account_changed') : storageError(error); }
        return { asset: takeAsset(row), takeId: id, cut: sourceSec > MAX_SECONDS };
    } finally {
        media.close();
        // `source` follows the move, so this covers a file that was never moved as well.
        remove(source);
        if (input) remove(input);
        importsInProgress.delete(fileName);
    }
}
