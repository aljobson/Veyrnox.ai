import { randomUUID } from 'expo-crypto';
import type { ApiClient } from './api';
import { getCacheUser, userDocStorage } from './appCache';
import { fetchCatalog } from './media';
import { MAX_TEXT } from './publishCompose';
import { resolvePublishPick } from './publishHandoff';
import { choiceMedia, type MediaChoice } from './publishMediaChoice';
import type { PostMedia } from './publishMediaSignature';
import { presetScopeToken } from './publishPresets';
import { listUploads } from './publishUploads';

// Durable user documents are swept at sign-out. Never persist signed URLs, destinations,
// schedule, approval state or a dispatch retry key. Each draft has its own file.
export interface PrivatePostDraft {
    id: string;
    owner: string;
    scope: string;
    modified: number;
    text: string;
    networkText: Record<string, string>;
    media: PostMedia[];
}

const prefix = (scope: string) => `private-post-v1.${scope}.`;
const key = (item: PrivatePostDraft) => prefix(item.scope) + item.id;
const validId = (id: unknown) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const caption = (value: unknown) => typeof value === 'string' && value.length <= MAX_TEXT;

function readDraft(raw: string | null, file: string, scope: string): PrivatePostDraft | null {
    if (!raw) return null;
    try {
        const item: PrivatePostDraft = JSON.parse(raw);
        if (!item.owner || item.owner !== getCacheUser() || item.scope !== scope || !validId(item.id) || key(item) !== file ||
            !Number.isFinite(item.modified) || !caption(item.text) || !item.networkText || typeof item.networkText !== 'object' ||
            Array.isArray(item.networkText) || !Object.values(item.networkText).every(caption) ||
            !Array.isArray(item.media) || !item.media.length || item.media.length > 10 ||
            !item.media.every(m => (m.mediaType === 'image' || m.mediaType === 'video') &&
                (m.jobId === undefined ? validId(m.uploadId) : validId(m.jobId) && m.uploadId === undefined))) return null;
        return item;
    } catch { return null; }
}

export async function privatePosts(scope: string): Promise<PrivatePostDraft[]> {
    if (!getCacheUser() || scope !== presetScopeToken()) return [];
    const files = (await userDocStorage.keys()).filter(file => file.startsWith(prefix(scope)));
    const rows = await Promise.all(files.map(async file => readDraft(await userDocStorage.get(file), file, scope)));
    return rows.filter((row): row is PrivatePostDraft => row !== null).sort((a, b) => b.modified - a.modified);
}

export async function savePrivatePost(scope: string, id: string | null, choices: MediaChoice[], text: string, networkText: Record<string, string>) {
    const owner = getCacheUser();
    if (!owner || scope !== presetScopeToken()) throw new Error('scope_changed');
    const item: PrivatePostDraft = { owner, scope, id: id ?? randomUUID(), modified: Date.now(), text, networkText, media: choiceMedia(choices) };
    const raw = JSON.stringify(item);
    if (!readDraft(raw, key(item), scope)) throw new Error('invalid_draft');
    await userDocStorage.set(key(item), raw);
    if (owner !== getCacheUser()) await userDocStorage.remove(key(item));
    return item;
}

export async function deletePrivatePost(item: PrivatePostDraft) {
    if (getCacheUser() === item.owner && item.scope === presetScopeToken()) await userDocStorage.remove(key(item));
}

// Resolve every attachment again, in order. Never silently reopen a partial carousel.
export async function restorePrivateMedia(api: ApiClient, item: PrivatePostDraft, uploadsEnabled: boolean, current: () => boolean) {
    const choices: MediaChoice[] = [];
    const uploads = item.media.some(m => m.uploadId) && uploadsEnabled ? await listUploads(api) : [];
    if (!current()) return null;
    const catalog = item.media.some(m => m.jobId) ? await fetchCatalog() : [];
    for (const media of item.media) {
        if (!current()) return null;
        if (media.jobId) {
            const result = await resolvePublishPick(api, media.jobId, [], catalog, current);
            if (!result?.pick || result.pick.mediaType !== media.mediaType) return null;
            choices.push(result.pick);
        } else {
            const upload = uploads.find(row => row.id === media.uploadId);
            if (!upload || !upload.mime_type.startsWith(media.mediaType + '/')) return null;
            choices.push({ kind: 'upload', uploadId: upload.id, mediaType: media.mediaType });
        }
    }
    return choices;
}
