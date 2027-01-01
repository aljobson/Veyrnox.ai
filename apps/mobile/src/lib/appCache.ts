import { Directory, File, Paths } from 'expo-file-system';
import { createCache, type Cache, type CacheStorage } from './cache';
import { clearBeatExports } from './beatNative/exportFiles';
import { isSyncChoiceKey } from './projectSyncKeys';

// The app's one cache: a small file per key under the private cache directory (the OS may reclaim it, which only
// costs a refetch). Library labels are personal data, so every per-user entry is keyed by user id and the whole
// cache is wiped when the user signs out, deletes the account, or a different user signs in.

const FILE_SUFFIX = '.json';
const USER_KEY = 'veyrnox.cache.v1.__user';

export function createFileStorage(dir: () => Directory, options: { synchronousWrites?: boolean } = {}): CacheStorage {
    const fileFor = (key: string) => new File(dir(), `${encodeURIComponent(key)}${FILE_SUFFIX}`);
    const ensureDir = () => {
        const d = dir();
        if (!d.exists) d.create({ intermediates: true, idempotent: true });
    };
    return {
        async get(key) {
            const file = fileFor(key);
            return file.exists ? file.text() : null;
        },
        async set(key, value) {
            ensureDir();
            const file = fileFor(key);
            if (!file.exists) file.create();
            if (options.synchronousWrites) file.writeSync(value);
            else await file.write(value);
        },
        async remove(key) {
            const file = fileFor(key);
            if (file.exists) file.delete();
        },
        async keys() {
            const d = dir();
            if (!d.exists) return [];
            return d
                .list()
                .filter((entry): entry is File => entry instanceof File && entry.name.endsWith(FILE_SUFFIX))
                .map((entry) => decodeURIComponent(entry.name.slice(0, -FILE_SUFFIX.length)));
        },
    };
}

export const exportDirectory = () => new Directory(Paths.cache, 'veyrnox-export');
/**
 * Makes one file in that folder. If the person signed in changed while it was being made, sign-out has already emptied
 * the folder, so the file is thrown away and nothing is handed on.
 */
export async function exportFile(name: string, make: (file: File) => Promise<unknown>): Promise<File> {
    const owner = getCacheUser();
    const directory = exportDirectory();
    if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
    const file = new File(directory, name);
    await make(file);
    if (getCacheUser() === owner) return file;
    if (file.exists) file.delete();
    throw new Error('account_changed');
}
// Copies that builds up to 125 left in the cache folder itself. Nothing else there has a name like these.
const OLD_COPY = /^veyrnox-(?:(?:job|[0-9a-f]{8})(?:-[a-z]+)?\.(?:png|jpg|webp|mp4|mp3|wav|bin)|report-[0-9a-f]{8}\.(?:pdf|pptx))$/;
// Best effort: a failed delete must never stop the cache wipe or the app launch that follows it.
export function clearExportFiles(): void {
    try {
        const directory = exportDirectory();
        if (directory.exists) directory.delete();
        for (const entry of Paths.cache.list()) if (entry instanceof File && OLD_COPY.test(entry.name)) entry.delete();
    } catch {
        // The OS may reclaim the cache directory; the next sign-out or launch retries.
    }
}

// Saved instrument takes are audio the person made, kept in the document directory under their own id.
export const instrumentTakeRoot = () => new Directory(Paths.document, 'veyrnox-instrument-takes');
export function clearInstrumentTakeFiles(): void {
    try {
        const directory = instrumentTakeRoot();
        if (directory.exists) directory.delete();
    } catch {
        // Best effort, like the export files: the next owner change or sign-out retries.
    }
}

export const appStorage: CacheStorage = createFileStorage(() => new Directory(Paths.cache, 'veyrnox-cache'));
export const userDocStorage: CacheStorage = createFileStorage(() => new Directory(Paths.document, 'veyrnox-user-docs'));
export const appCache: Cache = createCache(appStorage);

// The user id is the `sub` claim of the access token. Read only to key the cache; the token is not checked here.
export function userIdFromToken(accessToken: string): string | null {
    const part = accessToken.split('.')[1];
    if (!part) return null;
    try {
        const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
        const sub = (JSON.parse(json) as { sub?: unknown }).sub;
        return typeof sub === 'string' && sub ? sub : null;
    } catch {
        return null;
    }
}

let ownerTicket = 0;
let activeUser: string | null = null;
export type SessionLossReason = 'expired' | 'signout';
const userListeners = new Set<(user?: string | null, reason?: SessionLossReason) => void>();
// Face filters holds sensitive local photo state outside the cache. Notify it before
// switching accounts so that it can abort work and discard that state immediately.
export function subscribeCacheUser(listener: (user?: string | null, reason?: SessionLossReason) => void): () => void {
    userListeners.add(listener);
    return () => { userListeners.delete(listener); };
}
function setCacheUser(userId: string | null, reason?: SessionLossReason) {
    activeUser = userId;
    userListeners.forEach(listener => listener(userId, reason));
}

export const getCacheUser = (): string | undefined => activeUser ?? undefined;

// Called when a session is adopted. A different user than last time (including one from a previous launch) wipes
// everything first.
export async function bindCacheUser(userId: string | null, cache: Cache = appCache, storage: CacheStorage = appStorage, docs: CacheStorage = userDocStorage): Promise<void> {
    if (!userId) return;
    if (activeUser === userId) return;
    const ticket = ++ownerTicket;
    const live = () => ticket === ownerTicket;
    const last = activeUser ?? (await storage.get(USER_KEY).catch(() => null));
    if (!live()) return;
    setCacheUser(userId);
    if (last !== userId) { clearExportFiles(); clearBeatExports(); clearInstrumentTakeFiles(); await cache.clear(live); }
    if (!live()) return;
    await sweepUserDocs(userId, docs, live).catch(() => undefined);
    if (!live()) return;
    await storage.set(USER_KEY, userId).catch(() => undefined);
}

// Called when the session is dropped: sign-out, a lost session, or account deletion (which signs out).
export async function wipeCache(cache: Cache = appCache, docs: CacheStorage = userDocStorage, reason?: SessionLossReason): Promise<void> {
    const ticket = ++ownerTicket;
    const live = () => ticket === ownerTicket;
    setCacheUser(null, reason);
    clearExportFiles();
    clearBeatExports();
    clearInstrumentTakeFiles();
    await Promise.all([cache.clear(live), docs.keys().then(keys => Promise.all(keys.map(key => live() && !isSyncChoiceKey(key) ? docs.remove(key) : undefined)))]);
}

// For tests.
export function resetCacheUser() {
    ownerTicket += 1;
    setCacheUser(null);
}

// Durable ownership is independent of the purgeable cache's user marker.
export async function sweepUserDocs(userId: string, storage: CacheStorage = userDocStorage, live: () => boolean = () => true): Promise<void> {
    const keys = await storage.keys();
    if (!live()) return;
    for (const key of keys) {
        if (isSyncChoiceKey(key)) continue;
        let value: string | null;
        try { value = await storage.get(key); }
        catch { continue; } // A failed read says nothing about the record's owner.
        if (!live()) return;
        let owner: unknown;
        try { owner = JSON.parse(value ?? 'null')?.owner; } catch { owner = null; }
        if (typeof owner !== 'string' || !owner.trim() || owner !== userId) await storage.remove(key);
    }
}
