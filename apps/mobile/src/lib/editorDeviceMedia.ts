import { Directory, File, Paths } from 'expo-file-system';
import { getCacheUser, subscribeCacheUser, userDocStorage } from './appCache';
import type { CacheStorage } from './cache';
import type { ApiClient } from './api';
import { putFromDisk, type PutFile } from './uploads';
import { canonicalType } from './editorServerExportUploads';
import { UUID } from './editorServerExportStore';
import type { ProjectDocument } from './editorBridge';
import { editorMedia } from './editorMedia';
import { projectSync, subscribeProjectSync } from './projectSyncPreference';
import type { Media, Timeline } from './nativeEditorModel';

export type DeviceFile = { file: string; type: string; size: number; seconds?: number; verified?: true };
export type MediaCopyOptions = { expectedSha256?: string; expectedKind?: 'image' | 'video' | 'audio'; onProgress?(stage: 'copying' | 'verifying'): void; live?(): boolean };
type RecordData = { owner: string; projectId: string; items: Record<string, DeviceFile> };
const PREFIX = 'editor-device-media.';
const TOMB = 'editor-device-media-delete.';
const EXT: Record<string, string> = { 'video/mp4': 'mp4', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/quicktime': 'mov', 'audio/mp4': 'm4a' };
const root = () => new Directory(Paths.document, 'veyrnox-editor-media');
const erase = (entry: Directory | File) => { if (entry.exists) entry.delete(); };
// Not the person's own files: half-copied ones, and account videos the app downloaded itself (editorAnalysisSource.ts).
const holdsFile = (folder: Directory): boolean => folder.exists && folder.list().some(entry => entry instanceof Directory ? holdsFile(entry) : !entry.name.startsWith('analysis-') && !entry.name.endsWith('.pending'));
/** Whether any file added to the Editor, fonts included, is stored on this phone for any account. A folder that cannot be read counts as one. */
export function hasEditorFiles(): boolean {
    try { return holdsFile(root()) || holdsFile(new Directory(Paths.document, 'veyrnox-editor-fonts')); } catch { return true; }
}
const ascii = (bytes: Uint8Array, start: number, value: string) => [...value].every((char, index) => bytes[start + index] === char.charCodeAt(0));
export function matchesMediaSignature(type: string, bytes: Uint8Array) {
    type = canonicalType(type);
    if (type === 'image/png') return bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((value, index) => bytes[index] === value);
    if (type === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (type === 'image/webp') return bytes.length >= 12 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP');
    if (['video/mp4', 'video/quicktime', 'audio/mp4', 'audio/x-m4a'].includes(type)) return bytes.length >= 12 && ascii(bytes, 4, 'ftyp');
    if (['video/webm', 'audio/webm'].includes(type)) return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (type === 'audio/mpeg') return bytes.length >= 3 && (ascii(bytes, 0, 'ID3') || bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    if (type === 'audio/wav') return bytes.length >= 12 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WAVE');
    if (type === 'audio/ogg') return bytes.length >= 4 && ascii(bytes, 0, 'OggS');
    if (type === 'audio/aac') return bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
    return false;
}
const kindFor = (type: string) => type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type.startsWith('audio/') ? 'audio' : null;
export function createEditorMediaStore(storage: CacheStorage = userDocStorage) {
    let owner: string | null = null, epoch = 0;
    let pending: Promise<unknown> = Promise.resolve();
    let backupOff = false;
    const controllers = new Map<AbortController, string>();
    subscribeProjectSync((projectId, sync) => { if (sync !== 'on') controllers.forEach((id, controller) => { if (id === projectId) controller.abort(); }); });
    const serial = <T,>(fn: () => Promise<T>) => { const result = pending.then(fn); pending = result.catch(() => undefined); return result; };
    const slot = (prefix: string, user: string, project: string) => `${prefix}${user}.${project}`;
    const folder = (user: string, project: string) => {
        if (!UUID.test(user) || !UUID.test(project)) throw new Error('invalid_id');
        return new Directory(root(), user, project);
    };
    async function clean(user: string, project: string) {
        erase(folder(user, project));
        await storage.remove(slot(PREFIX, user, project));
        await storage.remove(slot(TOMB, user, project));
    }
    async function read(user: string, projectId: string): Promise<RecordData> {
        const raw = await storage.get(slot(PREFIX, user, projectId));
        try { const value = JSON.parse(raw || 'null'); if (value?.owner === user && value.projectId === projectId && value.items) return value; } catch { /* Missing/corrupt metadata does not erase files. */ }
        return { owner: user, projectId, items: {} };
    }
    function setOwner(next: string | null) {
        if (next !== owner) { epoch++; backupOff = false; controllers.forEach((_, controller) => controller.abort()); controllers.clear(); }
        owner = next;
        const token = epoch;
        return serial(async () => {
            if (token !== epoch) return;
            if (root().exists) for (const child of root().list()) if (child.name !== next) erase(child);
            for (const key of await storage.keys()) {
                if (token !== epoch) return;
                if (!key.startsWith(PREFIX) && !key.startsWith(TOMB)) continue;
                const raw = await storage.get(key);
                if (token !== epoch) return;
                let record: RecordData | null = null;
                try { record = JSON.parse(raw || 'null'); } catch { /* Clean foreign metadata below. */ }
                if (!next || record?.owner !== next) await storage.remove(key);
                else if (key.startsWith(TOMB)) await clean(next, record.projectId);
            }
        });
    }
    async function copy(projectId: string, mediaId: string, uri: string, type: string, seconds?: number | null, options: MediaCopyOptions = {}): Promise<DeviceFile | null> {
        const user = owner, token = epoch;
        return serial(async () => {
            const current = () => token === epoch && (options.live?.() ?? true);
            if (!user || !current() || !/^l-/.test(mediaId) || !UUID.test(mediaId.slice(2))) return null;
            let destination: File | undefined, temporary: File | undefined, published = false;
            try {
                const dir = folder(user, projectId); dir.create({ intermediates: true, idempotent: true });
                type = canonicalType(type);
                destination = new File(dir, `${mediaId}.${EXT[type] || 'bin'}`);
                temporary = new File(dir, `${mediaId}.${EXT[type] || 'bin'}.pending`); options.onProgress?.('copying');
                await new File(uri).copy(temporary, { overwrite: true });
                if (!current()) { erase(temporary); return null; }
                if (options.expectedSha256 || options.expectedKind) {
                    if (!/^[a-f0-9]{64}$/.test(options.expectedSha256 || '') || options.expectedKind !== kindFor(type)
                        || temporary.size < 1 || temporary.size > (options.expectedKind === 'video' ? 100 : 20) * 1024 * 1024) throw new Error('invalid_verified_media');
                    options.onProgress?.('verifying');
                    const handle = temporary.open(); let header: Uint8Array;
                    try { header = await handle.readBytes(16); } finally { handle.close(); }
                    if (!matchesMediaSignature(type, header) || !current()) throw new Error('invalid_verified_media');
                    const digest = await temporary.digest('SHA-256');
                    if (!current() || digest !== options.expectedSha256) throw new Error('invalid_verified_media');
                }
                await temporary.move(destination, { overwrite: true }); published = true;
                if (!current()) { erase(destination); return null; }
                const item: DeviceFile = { file: destination.uri, type, size: destination.size, ...(typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? { seconds, verified: true as const } : {}) };
                const record = await read(user, projectId);
                if (!current()) { erase(destination); return null; }
                record.items[mediaId] = item;
                await storage.set(slot(PREFIX, user, projectId), JSON.stringify(record));
                if (!current()) { erase(destination); await storage.remove(slot(PREFIX, user, projectId)); return null; }
                return item;
            } catch { if (temporary) { try { erase(temporary); } catch {} } if (published && destination) { try { erase(destination); } catch {} } return null; }
        });
    }
    async function remove(projectId: string, mediaId: string) {
        const user = owner, token = epoch;
        return serial(async () => {
            if (!user || token !== epoch || !mediaId.startsWith('l-') || !UUID.test(mediaId.slice(2))) return;
            const record = await read(user, projectId); if (token !== epoch) return;
            const item = record.items[mediaId]; if (item) { try { erase(new File(item.file)); } catch { /* Metadata cleanup still proceeds. */ } }
            delete record.items[mediaId]; await storage.set(slot(PREFIX, user, projectId), JSON.stringify(record));
        });
    }
    async function files(projectId: string): Promise<Record<string, DeviceFile>> {
        const user = owner, token = epoch;
        if (!user) return {};
        const record = await read(user, projectId);
        if (token !== epoch) return {};
        const result: Record<string, DeviceFile> = {};
        for (const [id, item] of Object.entries(record.items)) {
            try {
                if (!UUID.test(id.slice(2)) || !id.startsWith('l-')) continue;
                const expected = new File(folder(user, projectId), `${id}.${EXT[item.type] || 'bin'}`);
                if (!expected.exists) continue;
                // iOS can relocate Documents after an update or restore.
                result[id] = { ...item, file: expected.uri, size: expected.size };
            } catch { /* Keep metadata for older revisions, even if a file is temporarily unreadable. */ }
        }
        return result;
    }
    async function hydrate(projectId: string, document: ProjectDocument) {
        const media = (document.timeline as Timeline | undefined)?.media ?? {};
        return Object.fromEntries(Object.entries(await files(projectId)).filter(([id]) => media[id]).map(([id, file]) => [id, file.file]));
    }
    function removeProjectMedia(projectId: string) {
        const user = owner, token = epoch;
        return serial(async () => {
            if (!user || token !== epoch) return;
            await storage.set(slot(TOMB, user, projectId), JSON.stringify({ owner: user, projectId }));
            if (token !== epoch) return;
            await clean(user, projectId);
        }).catch(() => undefined);
    }
    async function backup(api: ApiClient, projectId: string, mediaId: string, file: DeviceFile, put: PutFile = putFromDisk): Promise<Media['assetSource'] | null> {
        const user = owner, token = epoch;
        if (!user || backupOff || !['video/mp4', 'audio/mpeg', 'audio/wav', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type)
            || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > (file.type === 'video/mp4' ? 100 : 20) * 1024 * 1024) return null;
        const controller = new AbortController(); controllers.set(controller, projectId);
        const live = () => token === epoch && !controller.signal.aborted;
        const allowed = async () => await projectSync(projectId) === 'on' && live();
        const path = `/api/v1/projects/${encodeURIComponent(projectId)}/assets`;
        try {
            if (!await allowed()) return null;
            const grant = await api.request<{ asset_id: string; upload_url: string; content_type: string; headers?: Record<string, string> }>(path, { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `edm-${mediaId.slice(2)}` }, body: JSON.stringify({ media_type: file.type, size_bytes: file.size }) });
            if (!await allowed() || !UUID.test(grant.asset_id) || !grant.upload_url?.startsWith('https://') || grant.content_type !== file.type) return null;
            await put(grant.upload_url, { 'Content-Type': grant.content_type, ...grant.headers }, file.file, () => {}, controller.signal);
            if (!await allowed()) return null;
            const result = await api.request<{ state: string }>(`${path}/${encodeURIComponent(grant.asset_id)}/inspect`, { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: '{}' });
            return result.state === 'inspected' && await allowed() ? { projectId, assetId: grant.asset_id } : null;
        } catch (error) { if (live() && (error as { status?: number }).status === 404) backupOff = true; return null; }
        finally { controllers.delete(controller); }
    }
    return { setOwner, copy, remove, files, hydrate, removeProjectMedia, backup };
}
export const editorDeviceMedia = createEditorMediaStore();
let nativeLifecycle: Promise<void> = Promise.resolve();
const queueNativeLifecycle = (work: () => Promise<void>) => {
    const result = nativeLifecycle.then(work, work);
    nativeLifecycle = result.catch(() => undefined);
    return result;
};

export async function setEditorMediaOwner(owner: string | null) {
    // The durable store and native cache share the same account source. The native client is
    // idempotent, so AuthProvider plus the cache subscription cannot adopt one owner twice.
    await Promise.all([
        editorDeviceMedia.setOwner(owner),
        queueNativeLifecycle(async () => {
            await editorMedia.setOwner(owner);
        }),
    ]);
}

export async function removeProjectMedia(projectId: string) {
    // cancelProject increments the JS generation synchronously before its native await, so no
    // late result can become visible while the durable project directory is being removed.
    const nativeRemoval = editorMedia.cancelProject(projectId);
    await Promise.all([
        editorDeviceMedia.removeProjectMedia(projectId),
        nativeRemoval,
    ]);
}
subscribeCacheUser(() => { void setEditorMediaOwner(getCacheUser() ?? null).catch(() => undefined); });
