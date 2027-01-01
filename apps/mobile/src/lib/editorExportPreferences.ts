import { getCacheUser, userDocStorage } from './appCache';
import type { CacheStorage } from './cache';
import type { LocalExportResolution } from './editorLocalExportSize';

export type EditorServerExportResolution = '2160p' | '1080p' | '720p';
export const DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION: EditorServerExportResolution = '1080p';
type Owner = string | undefined;

/** One size that an account picked, kept on this phone. Nothing usable reads as null, and no failure may block an export. */
function savedSize<T extends string>(prefix: string, sizes: readonly T[]) {
    const key = (owner: string) => `${prefix}:${owner}`, isSize = (value: unknown): value is T => sizes.includes(value as T);
    return {
        async read(storage: CacheStorage, owner: Owner): Promise<T | null> {
            if (!owner) return null;
            try {
                const value = JSON.parse((await storage.get(key(owner))) ?? 'null') as { owner?: unknown; resolution?: unknown } | null;
                if (value?.owner === owner && isSize(value.resolution)) return value.resolution;
                if (value !== null) await storage.remove(key(owner));
            } catch { /* A missing or damaged preference must not block export. */ }
            return null;
        },
        async write(resolution: T, storage: CacheStorage, owner: Owner, liveOwner: () => Owner): Promise<boolean> {
            if (!owner || !isSize(resolution)) return false;
            try {
                await storage.set(key(owner), JSON.stringify({ owner, resolution }));
                if (owner !== liveOwner()) { await storage.remove(key(owner)); return false; }
                return true;
            } catch { return false; }
        },
    };
}

const cloudSize = savedSize<EditorServerExportResolution>('editor.export.preferences.v1', ['2160p', '1080p', '720p']);
// The sign-out warning knows both by the first part of the name: a saved size is not work that a person would lose.
const phoneSize = savedSize<LocalExportResolution>('editor.export.preferences.phone.v1', ['720p', '1080p', '4k']);

export const readEditorExportResolution = async (storage: CacheStorage = userDocStorage, owner: Owner = getCacheUser()): Promise<EditorServerExportResolution> =>
    await cloudSize.read(storage, owner) ?? DEFAULT_EDITOR_SERVER_EXPORT_RESOLUTION;
export const writeEditorExportResolution = (resolution: EditorServerExportResolution, storage: CacheStorage = userDocStorage, owner: Owner = getCacheUser(),
    liveOwner: () => Owner = getCacheUser) => cloudSize.write(resolution, storage, owner, liveOwner);
export const readPhoneExportResolution = (storage: CacheStorage = userDocStorage, owner: Owner = getCacheUser()) => phoneSize.read(storage, owner);
export const writePhoneExportResolution = (resolution: LocalExportResolution, storage: CacheStorage = userDocStorage, owner: Owner = getCacheUser(),
    liveOwner: () => Owner = getCacheUser) => phoneSize.write(resolution, storage, owner, liveOwner);
