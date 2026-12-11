import { formatLocale, t } from './i18n';
import type { ApiClient } from './api';
import { notifyProjectsChanged } from './projectsChanged';

// ADR-0131: workspaces and projects (the editor's cloud saves). Reading, plus create, rename, delete and restore a version (same routes as the web). The routes sit behind TENANT_PROJECTS_ENABLED
// and answer 404 while it is off. They also return errors as {error:{code,message}} (an object), which the API client
// reports with the code 'unknown', so the wording here follows the HTTP status.

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

export interface Workspace {
    readonly id: string;
    readonly name: string;
    readonly isDefault: boolean;
}

export interface Project {
    readonly id: string;
    readonly workspaceId: string | null;
    readonly folderId: string | null;
    readonly name: string;
    readonly version: number;
    readonly createdAt: string | null;
    readonly updatedAt: string | null;
    // Newest saved document revision and when it was saved (the project row's own version/updated_at only move on rename).
    readonly latestRevision: number | null;
    readonly savedAt: string | null;
    readonly editingTimeSavedSeconds: number | null;
}

export interface ProjectFolder {
    readonly id: string;
    readonly workspaceId: string;
    readonly parentId: string | null;
    readonly name: string;
    readonly version: number;
}

export interface Version {
    readonly revision: number;
    readonly createdAt: string | null;
    readonly restoredFrom: number | null;
}

export function parseWorkspaces(body: unknown): Workspace[] {
    const list = isObject(body) && Array.isArray(body.workspaces) ? body.workspaces : [];
    const out: Workspace[] = [];
    for (const raw of list) {
        if (!isObject(raw)) continue;
        const id = str(raw.id);
        if (id) out.push({ id, name: str(raw.name) ?? t('projects.workspace'), isDefault: raw.is_default === true });
    }
    return out;
}

export function parseProject(raw: unknown): Project | null {
    const r = isObject(raw) && isObject(raw.project) ? raw.project : raw;
    if (!isObject(r)) return null;
    const id = str(r.id);
    if (!id) return null;
    return {
        id,
        workspaceId: str(r.workspace_id),
        folderId: str(r.folder_id),
        name: str(r.name) ?? t('projects.untitledproject'),
        version: typeof r.version === 'number' && Number.isInteger(r.version) && r.version >= 0 ? r.version : 0,
        createdAt: str(r.created_at),
        updatedAt: str(r.updated_at),
        latestRevision: typeof r.latest_revision === 'number' && Number.isInteger(r.latest_revision) && r.latest_revision > 0 ? r.latest_revision : null,
        savedAt: str(r.saved_at),
        editingTimeSavedSeconds: typeof r.editing_time_saved_seconds === 'number' && Number.isSafeInteger(r.editing_time_saved_seconds) && r.editing_time_saved_seconds > 0
            ? r.editing_time_saved_seconds : null,
    };
}

export function parseProjectFolder(raw: unknown): ProjectFolder | null {
    const r = isObject(raw) && isObject(raw.folder) ? raw.folder : raw;
    if (!isObject(r)) return null;
    const id = str(r.id), workspaceId = str(r.workspace_id), name = str(r.name);
    if (!id || !workspaceId || !name) return null;
    return {
        id,
        workspaceId,
        parentId: str(r.parent_id),
        name,
        version: typeof r.version === 'number' && Number.isInteger(r.version) && r.version > 0 ? r.version : 1,
    };
}

export function parseProjectFolders(body: unknown): ProjectFolder[] {
    const list = isObject(body) && Array.isArray(body.folders) ? body.folders : [];
    return list.map(parseProjectFolder).filter((folder): folder is ProjectFolder => folder !== null);
}

export function folderLabel(folder: ProjectFolder, folders: readonly ProjectFolder[]): string {
    const names = [folder.name];
    let parentId = folder.parentId;
    const seen = new Set([folder.id]);
    while (parentId && names.length < 4 && !seen.has(parentId)) {
        seen.add(parentId);
        const parent = folders.find((candidate) => candidate.id === parentId);
        if (!parent) break;
        names.unshift(parent.name);
        parentId = parent.parentId;
    }
    return names.join(' / ');
}

export function editingTimeSavedClock(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(safe / 3600);
    const minutes = Math.floor(safe % 3600 / 60);
    const remainder = safe % 60;
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
        : `${minutes}:${String(remainder).padStart(2, '0')}`;
}

export const projectVersion = (p: Pick<Project, 'version' | 'latestRevision'>): number => p.latestRevision ?? p.version;
export const projectSavedAt = (p: Pick<Project, 'savedAt' | 'updatedAt' | 'createdAt'>): string | null => p.savedAt ?? p.updatedAt ?? p.createdAt;

export function parseProjects(body: unknown): Project[] {
    const list = isObject(body) && Array.isArray(body.projects) ? body.projects : [];
    return list.map(parseProject).filter((p): p is Project => p !== null);
}

export function parseHistory(body: unknown): { versions: Version[]; nextBefore: number | null } {
    const b = isObject(body) ? body : {};
    const versions: Version[] = [];
    for (const raw of Array.isArray(b.versions) ? b.versions : []) {
        if (!isObject(raw) || typeof raw.revision !== 'number' || !Number.isInteger(raw.revision)) continue;
        versions.push({ revision: raw.revision, createdAt: str(raw.created_at), restoredFrom: typeof raw.restored_from === 'number' ? raw.restored_from : null });
    }
    return { versions, nextBefore: typeof b.next_before === 'number' ? b.next_before : null };
}

// Adds a page to what is shown, skipping revisions already shown; `added` is false when a page brought nothing new.
export function mergeVersions(existing: readonly Version[], next: readonly Version[]): { versions: Version[]; added: boolean } {
    const seen = new Set(existing.map((v) => v.revision));
    const fresh = next.filter((v) => !seen.has(v.revision) && seen.add(v.revision));
    return { versions: [...existing, ...fresh], added: fresh.length > 0 };
}

export const versionLabel = (v: Version): string => (v.restoredFrom !== null ? t('projects.restoredVersion', { version: v.revision, source: v.restoredFrom }) : t('projects.revisionLabel', { version: v.revision }));

const enc = encodeURIComponent;
export const fetchWorkspaces = async (api: ApiClient) => parseWorkspaces(await api.request('/api/v1/workspaces'));
export const fetchProjects = async (api: ApiClient, workspaceId: string) => parseProjects(await api.request(`/api/v1/projects?workspace_id=${enc(workspaceId)}`));
export const fetchProjectFolders = async (api: ApiClient, workspaceId: string) => parseProjectFolders(await api.request(`/api/v1/project-folders?workspace_id=${enc(workspaceId)}`));
export const fetchProject = async (api: ApiClient, id: string) => parseProject(await api.request(`/api/v1/projects/${enc(id)}`));
export const fetchHistory = async (api: ApiClient, id: string, before?: number) =>
    parseHistory(await api.request(`/api/v1/projects/${enc(id)}/history${before === undefined ? '' : `?before=${enc(String(before))}`}`));

// A successful write tells any open project list to fetch again.
const changed = <T>(value: T): T => { notifyProjectsChanged(); return value; };
const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;
// A name the server accepts: 1 to 120 characters, no control characters (packages/security/input.js, projectName).
export const cleanProjectName = (v: string): string | null => {
    const name = v.trim();
    return name && name.length <= 120 && !/[\u0000-\u001f]/.test(name) ? name : null;
};
// Create is idempotent on the key, so a retry of the same tap makes one project.
export const createProject = async (api: ApiClient, workspaceId: string, name: string, idempotencyKey: string) =>
    changed(parseProject(await api.request('/api/v1/projects', { method: 'POST', headers: { ...JSON_HEADERS, 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ workspace_id: workspaceId, name }) })));
// Rename and delete carry the version the person was looking at; a stale one is refused (409) instead of overwriting.
export const renameProject = async (api: ApiClient, id: string, name: string, version: number) =>
    changed(parseProject(await api.request(`/api/v1/projects/${enc(id)}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ name, version }) })));
export const deleteProject = async (api: ApiClient, id: string, version: number) =>
    changed(await api.request(`/api/v1/projects/${enc(id)}`, { method: 'DELETE', headers: JSON_HEADERS, body: JSON.stringify({ version }) }));
export const createProjectFolder = async (api: ApiClient, workspaceId: string, parentId: string | null, name: string, idempotencyKey: string) =>
    changed(parseProjectFolder(await api.request('/api/v1/project-folders', { method: 'POST', headers: { ...JSON_HEADERS, 'Idempotency-Key': idempotencyKey }, body: JSON.stringify({ workspace_id: workspaceId, parent_id: parentId, name }) })));
export const renameProjectFolder = async (api: ApiClient, id: string, name: string, version: number) =>
    changed(parseProjectFolder(await api.request(`/api/v1/project-folders/${enc(id)}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ name, version }) })));
export const deleteProjectFolder = async (api: ApiClient, id: string, version: number) =>
    changed(await api.request(`/api/v1/project-folders/${enc(id)}`, { method: 'DELETE', headers: JSON_HEADERS, body: JSON.stringify({ version }) }));
export const moveProjectToFolder = async (api: ApiClient, id: string, folderId: string | null, version: number) =>
    changed(parseProject(await api.request(`/api/v1/projects/${enc(id)}`, { method: 'PATCH', headers: JSON_HEADERS, body: JSON.stringify({ folder_id: folderId, version }) })));
// Restoring writes a new version copied from an older one; nothing is lost.
// The document route requires an Idempotency-Key (packages/security/input.js); the caller keeps one key per restore tap.
export const restoreVersion = async (api: ApiClient, id: string, currentRevision: number, restoreRevision: number, idempotencyKey?: string) =>
    changed(await api.request(`/api/v1/projects/${enc(id)}/document`, { method: 'PUT', headers: { ...JSON_HEADERS, ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) }, body: JSON.stringify({ expected_revision: currentRevision, restore_revision: restoreRevision }) }));

export function projectsErrorMessage(err: unknown): string {
    const status = (err as { status?: unknown } | null)?.status;
    const body = (err as { body?: unknown } | null)?.body;
    const code = isObject(body) && isObject(body.error) ? str(body.error.code) : null;
    if (code === 'NAME_CONFLICT') return t('projects.folderNameConflict');
    if (code === 'FOLDER_NOT_EMPTY') return t('projects.folderNotEmpty');
    if (code === 'FOLDER_DEPTH_LIMIT') return t('projects.folderDepthLimit');
    if (code === 'LIMIT_REACHED') return t('projects.folderLimitReached');
    if (status === 0) return t('projects.noconnectionCheckyourinternetandtry');
    if (status === 404) return t('projects.projectsarenotavailableyet');
    if (status === 409) return t('projects.thisprojectchangedsomewhereelseReloadit');
    if (status === 401 || status === 403) return t('projects.youdonothavepermissiontosee');
    if (status === 429) return t('projects.toomanyrequestsTryagainina');
    if (status === 502 || status === 503) return t('projects.theserviceisbusyTryagainin');
    return t('projects.somethingwentwrongTryagain');
}

// The project row's own `version` only counts renames, so every project reads "1". The dates are what people tell projects apart by;
// the strings carry a leading " · " separator for the old "Version N" line, which is dropped here.
export const projectDates = (p: Pick<Project, 'createdAt' | 'updatedAt'>, withTime = false): string => {
    const when = (iso: string) => (withTime ? new Date(iso).toLocaleString(formatLocale()) : new Date(iso).toLocaleDateString(formatLocale()));
    const line = `${p.createdAt ? t('projects.created', { value1: when(p.createdAt) }) : ''}${p.updatedAt ? t('projects.updated', { value1: when(p.updatedAt) }) : ''}`;
    return line.replace(/^[\s·]+/, '');
};
