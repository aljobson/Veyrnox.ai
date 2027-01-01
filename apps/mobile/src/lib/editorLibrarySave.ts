import { ApiError, type ApiClient } from './api';
import { t } from './i18n';
import { putFromDisk, type PutFile } from './uploads';

// ADR-0089 amendment 1: a finished phone export saved to the person's private Library. The file never enters memory: it is
// hashed and sent from disk, and it counts as saved only when the server has checked the stored bytes.

/** The server's own limit (EDITOR_LIBRARY_MAX_BYTES). */
export const LIBRARY_SAVE_MAX_BYTES = 500 * 1024 * 1024;
const PATH = '/api/v1/library/editor-renders', LABEL_MAX = 160;
const RESERVE_MS = 30_000, CHECK_MS = 180_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LibrarySaveResult = 'saved' | 'cancelled' | 'too-large' | 'codec' | 'full' | 'offline' | 'failed';
export type LibrarySaveDependencies = { hash(uri: string): Promise<string>; put: PutFile; newKey(): string };
type LibraryExport = { /** The finished file's own id: trying it again continues the same save. */ id: string; uri: string; size: number; label: string; rightsConfirmed: boolean };
type Watch = { /** Null while there is no share to show: the file is being read, or the server is checking it. */ onProgress(share: number | null): void; signal: AbortSignal };

const fromDisk: LibrarySaveDependencies = {
    hash: async uri => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- native module, loaded only when a save starts
        const { File } = require('expo-file-system') as typeof import('expo-file-system');
        return new File(uri).digest('SHA-256');
    },
    put: putFromDisk,
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- same
    newKey: () => (require('expo-crypto') as typeof import('expo-crypto')).randomUUID(),
};
/** Why the server would turn this file away, known before a fee is settled or a byte is sent. */
export const libraryRefusal = ({ size, videoCodec }: { size: number; videoCodec?: string }): 'too-large' | 'codec' | null =>
    size > LIBRARY_SAVE_MAX_BYTES ? 'too-large' : videoCodec !== undefined && videoCodec !== 'avc1' ? 'codec' : null;
/** The key a file's save goes on under once its first one closed, so each further try is still the same save. */
const reopened = new Map<string, string>();
/** The server's id for a file that was sent in full but is not confirmed as stored, so a further try asks for the check alone. */
const sent = new Map<string, string>();
const labelFor = (name: string) => name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LABEL_MAX).trim() || t('libraryFiles.untitledvideo');
const goOn = (signal: AbortSignal) => { if (signal.aborted) throw new ApiError(0, 'upload_cancelled'); };
/** Reading a file cannot be stopped, so stopping only stops the wait for it. */
const untilStopped = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> => new Promise((resolve, reject) => {
    const stop = () => reject(new ApiError(0, 'upload_cancelled'));
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});
const field = (body: unknown, name: string): unknown => body && typeof body === 'object' ? (body as Record<string, unknown>)[name] : undefined;

export async function saveExportToLibrary(api: Pick<ApiClient, 'request'>, file: LibraryExport, { onProgress, signal }: Watch,
    { hash, put, newKey } = fromDisk): Promise<LibrarySaveResult> {
    if (!file.rightsConfirmed) return 'failed';
    if (file.size > LIBRARY_SAVE_MAX_BYTES) return 'too-large';
    const check = async (id: string): Promise<LibrarySaveResult> => {
        goOn(signal); onProgress(null);
        // Here 429 means too many checks this minute, not a full Library.
        const checked = await api.request<unknown>(`${PATH}/${id}/inspect`, { method: 'POST', signal }, { timeoutMs: CHECK_MS })
            .catch(error => {
                // 400: what arrived is not the export, so a further try sends the file again.
                if (error instanceof ApiError && error.status === 400) sent.delete(file.id);
                throw error instanceof ApiError && error.status === 429 ? new ApiError(503, 'busy') : error;
            });
        if (field(checked, 'state') !== 'stored') return 'failed';
        sent.delete(file.id); return 'saved';
    };
    try {
        const earlier = sent.get(file.id), answer = earlier && await check(earlier).catch(error => {
            // 404 or 409: the server does not have the whole file, so it is sent again.
            if (!(error instanceof ApiError && (error.status === 404 || error.status === 409))) throw error;
            sent.delete(file.id); return null;
        });
        if (answer) return answer;
        onProgress(null);
        const sha256 = (await untilStopped(hash(file.uri), signal)).toLowerCase();
        const reserve = (key: string) => { goOn(signal); return api.request<unknown>(PATH, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `phone-save-${key}` },
            body: JSON.stringify({ label: labelFor(file.label), sha256, size_bytes: file.size, rights_confirmed: true }) }, { timeoutMs: RESERVE_MS }); };
        // 409: the 15 minutes to upload under that key are over, so this one save starts afresh.
        const grant = await reserve(reopened.get(file.id) ?? file.id).catch(error => {
            if (!(error instanceof ApiError && error.status === 409)) throw error;
            const key = newKey(); reopened.set(file.id, key); return reserve(key);
        });
        const id = field(grant, 'id'), url = field(grant, 'upload_url'), headers = field(grant, 'headers');
        if (typeof id !== 'string' || !UUID.test(id)) return 'failed';
        if (field(grant, 'state') === 'stored') return 'saved';
        if (typeof url !== 'string' || !url.startsWith('https://') || !headers || typeof headers !== 'object') return 'failed';
        onProgress(0);
        // 412: an earlier try already sent these bytes.
        await put(url, headers as Record<string, string>, file.uri, onProgress, signal)
            .catch(error => { if (!(error instanceof ApiError && error.status === 412)) throw error; });
        sent.set(file.id, id);
        return await check(id);
    } catch (error) {
        if (signal.aborted) return 'cancelled';
        if (!(error instanceof ApiError)) return 'failed';
        return error.status === 429 ? 'full' : error.status === 0 ? 'offline' : 'failed';
    }
}
