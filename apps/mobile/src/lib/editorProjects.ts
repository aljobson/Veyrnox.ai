import { t } from './i18n';
import { ApiError, type ApiClient } from './api';
import { MEDIA_ID, validDocument, type AssetError, type ProjectDocument } from './editorBridge';
import { repairPresetBrightness } from './editorFilterPresets';
import { mediaApi } from './media';
import { observe } from './network';
import { fetchWorkspaces, parseProject } from './projects';
import { notifyProjectsChanged } from './projectsChanged';

export interface DocumentHead { revision: number; document: ProjectDocument }
export async function defaultWorkspace(api: ApiClient) {
    const list = await observe(fetchWorkspaces(api));
    return list.find(w => w.isDefault) ?? list[0] ?? null;
}
export async function createProject(api: ApiClient, workspaceId: string, name: string, key: string) {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) throw new ApiError(400, 'invalid_name');
    const result = parseProject(await observe(api.request('/api/v1/projects', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ workspace_id: workspaceId, name: trimmed }),
    })));
    if (!result) throw new ApiError(503, 'invalid_response');
    notifyProjectsChanged();
    return result;
}
const path = (id: string) => `/api/v1/projects/${encodeURIComponent(id)}/document`;
export async function getDocument(api: ApiClient, id: string): Promise<DocumentHead> {
    const head = await observe(api.request<DocumentHead>(path(id)));
    if (!Number.isSafeInteger(head?.revision) || head.revision < 0 || !validDocument(head.document, id)) throw new ApiError(503, 'invalid_response');
    return { ...head, document: repairPresetBrightness(head.document) };
}
export async function getDocumentAt(api: ApiClient, id: string, revision: number): Promise<DocumentHead> {
    const head = await observe(api.request<DocumentHead>(`${path(id)}?revision=${encodeURIComponent(String(revision))}`));
    if (!Number.isSafeInteger(head?.revision) || head.revision < 0 || !validDocument(head.document, id)) throw new ApiError(503, 'invalid_response');
    return { ...head, document: repairPresetBrightness(head.document) };
}
export type ManualEditorCommitStatus = { committed: boolean; pending: boolean; canceled: boolean; revision: number | null };
export async function getManualEditorCommitStatus(api: ApiClient, id: string, key: string): Promise<ManualEditorCommitStatus> {
    const result = await observe(api.request<{ ok: boolean; committed: boolean; pending: boolean; canceled: boolean; revision: number | null }>(`${path(id)}?manual_commit_status=1`, {
        headers: { 'Idempotency-Key': key },
    }));
    if (result?.ok !== true || typeof result.committed !== 'boolean' || typeof result.pending !== 'boolean' || typeof result.canceled !== 'boolean'
        || (result.revision !== null && (!Number.isSafeInteger(result.revision) || result.revision < 1))
        || Number(result.committed) + Number(result.pending) + Number(result.canceled) > 1
        || (result.committed || result.pending || result.canceled) !== (result.revision !== null)) throw new ApiError(503, 'invalid_response');
    return { committed: result.committed, pending: result.pending, canceled: result.canceled, revision: result.revision };
}
async function settleManualEditorCommit(api: ApiClient, id: string, key: string, method: 'PATCH' | 'POST' | 'DELETE') {
    const result = await observe(api.request<{ ok: boolean; revision: number | null }>(path(id), { method, headers: { 'Idempotency-Key': key } }));
    if (result?.ok !== true || (result.revision !== null && (!Number.isSafeInteger(result.revision) || result.revision < 1)))
        throw new ApiError(503, 'invalid_response');
    return result.revision;
}
export const finalizeManualEditorCommit = (api: ApiClient, id: string, key: string) => settleManualEditorCommit(api, id, key, 'POST');
export const beginManualEditorDelivery = (api: ApiClient, id: string, key: string) => settleManualEditorCommit(api, id, key, 'PATCH');
export const cancelManualEditorCommit = (api: ApiClient, id: string, key: string) => settleManualEditorCommit(api, id, key, 'DELETE');
export async function putDocument(api: ApiClient, id: string, expectedRevision: number, document: ProjectDocument, key: string) {
    const result = await observe(api.request<{ revision: number }>(path(id), {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ expected_revision: expectedRevision, document }),
    }));
    if (!Number.isSafeInteger(result?.revision) || result.revision <= expectedRevision) throw new ApiError(503, 'invalid_response');
    notifyProjectsChanged();
    return result;
}
export async function quoteManualEditorCommit(api: ApiClient, id: string, expectedRevision: number, document: ProjectDocument): Promise<number> {
    const result = await observe(api.request<{ ok: boolean; credits: number }>(path(id), {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_revision: expectedRevision, document, manual_commit: { mode: 'quote' } }),
    }));
    if (result?.ok !== true || ![0, 5].includes(result.credits)) throw new ApiError(503, 'invalid_response');
    return result.credits;
}
export async function putPaidDocument(api: ApiClient, id: string, expectedRevision: number, document: ProjectDocument, key: string, expectedCredits: number) {
    if (![0, 5].includes(expectedCredits)) throw new ApiError(400, 'invalid_credits');
    const result = await observe(api.request<{ revision: number; credits: number }>(path(id), {
        method: 'PUT', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({ expected_revision: expectedRevision, document, manual_commit: { mode: 'commit', expected_credits: expectedCredits } }),
    }));
    if (!Number.isSafeInteger(result?.revision) || result.revision <= expectedRevision || ![0, 5].includes(result.credits)) throw new ApiError(503, 'invalid_response');
    notifyProjectsChanged();
    return result;
}
export function conflictCopyName(name: string) {
    const base = name.trim() || t('editorProjects.project'), suffix = ' — edit copy';
    return `${base.slice(0, 120 - suffix.length).trimEnd()}${suffix}`;
}
export class AssetResolutionError extends Error {
    constructor(readonly code: AssetError) { super(code); }
}
export async function resolveAsset(api: ApiClient, mediaId: string, now: number) {
    const match = MEDIA_ID.exec(mediaId);
    if (!match) throw new AssetResolutionError('unavailable');
    try {
        const asset = await observe(mediaApi(api).getAsset(match[1], match[2])) as { url: string; mime_type: string; expires_in?: number; asset_expires_at?: string };
        if (new URL(asset.url).protocol !== 'https:' || !/^(video|audio|image)\//.test(asset.mime_type)) throw new AssetResolutionError('unavailable');
        if (asset.asset_expires_at && Date.parse(asset.asset_expires_at) <= now) throw new AssetResolutionError('expired');
        const seconds = asset.expires_in === undefined ? 900 : asset.expires_in;
        if (!Number.isFinite(seconds) || seconds <= 0) throw new AssetResolutionError('expired');
        return { url: asset.url, mime: asset.mime_type, expiresAt: now + Math.min(seconds, 900) * 1000 };
    } catch (err) {
        if (err instanceof AssetResolutionError) throw err;
        const status = (err as ApiError).status;
        throw new AssetResolutionError(status === 0 ? 'offline' : status === 429 ? 'rate_limited' : 'unavailable');
    }
}
export function editorErrorKey(status: number): string {
    if ([403, 404, 503].includes(status)) return 'editor.unavailable';
    if (status === 0) return 'editor.offline';
    if (status === 400) return 'editor.rejected';
    if (status === 409) return 'editor.conflict';
    if (status === 429) return 'editor.paused';
    return 'editor.retry';
}
