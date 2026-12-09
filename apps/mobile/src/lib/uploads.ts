import { t } from './i18n';
import { ApiError, type ApiClient } from './api';

// The most uploaded-but-unused files one account can hold (the server's MAX_PENDING_UPLOADS). Unused ones clear after 24 hours.
export const MAX_UNUSED_UPLOADS = 20;

interface UploadGrant {
    readonly key: string;
    readonly upload_url: string;
    readonly content_type: string;
    readonly headers?: Record<string, string>;
}

// Sends one local file to a presigned URL. Reports progress from 0 to 1.
export type PutFile = (url: string, headers: Record<string, string>, uri: string, onProgress: (fraction: number) => void, signal: AbortSignal) => Promise<void>;

// React Native fetch cannot report upload progress, so the file goes through XMLHttpRequest.
export const putFile: PutFile = async (url, headers, uri, onProgress, signal) => {
    const blob = await (await fetch(uri, { signal })).blob();
    await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', url);
        for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
        xhr.upload.onprogress = (e) => e.lengthComputable && e.total > 0 && onProgress(e.loaded / e.total);
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`put_${xhr.status}`)));
        xhr.onerror = () => reject(new Error('put_network'));
        xhr.onabort = () => reject(new Error('put_aborted'));
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
        if (signal.aborted) { xhr.abort(); reject(new Error('put_aborted')); return; }
        xhr.send(blob);
    });
};

// Mints a presigned URL, sends the file, and returns the storage key a generation refers to.
// Bytes go straight to storage; the key is what the server later inspects and checks for ownership.
export async function uploadSource(
    api: ApiClient,
    file: { readonly uri: string; readonly size?: number },
    contentType: string,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
    put: PutFile = putFile,
    purpose?: 'music_voice_evidence',
): Promise<string> {
    if (signal.aborted) throw new ApiError(0, 'upload_cancelled');
    const grant = await api.request<UploadGrant>('/api/v1/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content_type: contentType, size_bytes: file.size, ...(purpose ? { purpose } : {}) }),
        signal,
    });
    try {
        if (signal.aborted) throw new ApiError(0, 'upload_cancelled');
        await put(grant.upload_url, { 'Content-Type': grant.content_type, ...(grant.headers ?? {}) }, file.uri, onProgress, signal);
    } catch {
        throw new ApiError(0, signal.aborted ? 'upload_cancelled' : 'upload_failed');
    }
    return grant.key;
}

// Saying "Not now" to the AI-sharing question is a choice, not a failure: screens show no error for it.
export const isConsentDeclined = (err: unknown): boolean => err instanceof ApiError && err.code === 'consent_declined';

export function uploadMessage(err: unknown): string {
    if (!(err instanceof ApiError)) return t('uploads.couldnotuploadthatfileTryagain');
    switch (err.code) {
        case 'insufficient_credits':
            return t('uploads.youneedcreditstouploadafile');
        case 'too_many_pending_uploads':
            return t('uploads.unusedFull', { max: MAX_UNUSED_UPLOADS });
        case 'upload_budget_exceeded':
            return t('uploads.allowanceFull', { max: MAX_UNUSED_UPLOADS });
        case 'rate_limited':
            return t('uploads.toomanyuploadsrightnowWaita');
        case 'upload_too_large':
            return t('uploads.thatfileistoolarge');
        case 'upload_type_not_allowed':
            return t('uploads.thatfiletypeisnotsupported');
        case 'network':
            return t('uploads.noconnectionCheckitandtryagain');
        case 'upload_cancelled':
            return t('uploads.uploadcancelled');
        default:
            return t('uploads.couldnotuploadthatfileTryagain');
    }
}

// Publish uploads stream from disk; the existing generation upload path above is unchanged.
export const putFromDisk: PutFile = async (url, headers, uri, onProgress, signal) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- keep generation imports unchanged
    const { File, UploadTask, UploadType } = require('expo-file-system') as typeof import('expo-file-system');
    const safeHeaders = Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== 'content-length'));
    // Foreground on purpose: expo-file-system's background session crashes on iOS 27 (see uploadForegroundSession.test.ts).
    let task: InstanceType<typeof UploadTask> | undefined;
    try {
        if (signal.aborted) throw new ApiError(0, 'upload_cancelled');
        task = new UploadTask(new File(uri), url, {
            httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers: safeHeaders,
            onProgress: ({ bytesSent, totalBytes }) => { if (totalBytes > 0) onProgress(bytesSent / totalBytes); },
            signal, sessionType: 'foreground',
        });
        const result = await task.uploadAsync();
        if (signal.aborted) throw new ApiError(0, 'upload_cancelled');
        if (result.status < 200 || result.status >= 300) throw new ApiError(result.status, result.status === 403 ? 'upload_url_expired' : 'upload_failed');
    } catch (err) {
        if (signal.aborted || (err as Error)?.name === 'AbortError') throw new ApiError(0, 'upload_cancelled');
        if (err instanceof ApiError) throw err;
        throw new ApiError(0, 'upload_failed');
    } finally { task?.release(); }
};
