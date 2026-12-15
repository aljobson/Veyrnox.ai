// Stale-while-revalidate store for the few reads that make the app usable offline: balance, the Library list and
// the model catalog. Nothing else is cached, and nothing the screen does not already show. Cleared on sign-out and
// on account deletion. Paid actions never go through here.

import { isBalance } from './responseShapes';
import { ApiError } from './api';

export interface CacheStorage {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
    keys(): Promise<string[]>;
}

export function createMemoryStorage(): CacheStorage {
    const map = new Map<string, string>();
    return {
        get: async (key) => map.get(key) ?? null,
        set: async (key, value) => void map.set(key, value),
        remove: async (key) => void map.delete(key),
        keys: async () => [...map.keys()],
    };
}

export interface CachePolicy {
    readonly name: string;
    // Whether the value belongs to one person (keyed by user id) or is the same public data for everyone.
    readonly perUser: boolean;
    // Younger than this: used as it is, no refetch.
    readonly freshMs: number;
    // Older than this: discarded unread. Past freshMs but under this, shown labelled stale while a refetch runs.
    readonly maxAgeMs: number;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const POLICIES = {
    // Balance and Library freshMs 0: a screen always refetches on focus (a purchase or a creation elsewhere must show
    // at once); the saved copy only fills the gap while that runs, or stands in when it fails.
    chatDrafts: { name: 'chat-drafts', perUser: true, freshMs: 0, maxAgeMs: 30 * DAY },
    chatStars: { name: 'chat-stars', perUser: true, freshMs: 0, maxAgeMs: 365 * DAY },
    balance: { name: 'balance', perUser: true, freshMs: 0, maxAgeMs: DAY },
    library: { name: 'library', perUser: true, freshMs: 0, maxAgeMs: 7 * DAY },
    // Ids of deleted creations, applied to the saved Library page when it is read; kept no longer than that page.
    libraryDeleted: { name: 'library-deleted', perUser: true, freshMs: 0, maxAgeMs: 7 * DAY },
    // Starred creations (ADR-0156): job ids only, local, per account, wiped with the cache on sign-out.
    favourites: { name: 'favourites', perUser: true, freshMs: 0, maxAgeMs: 365 * DAY },
    // Set once this phone has met the account's favourites list (ADR-0340): the first time it adds its own stars to it,
    // after that the account's list replaces this phone's. Per account; wiped with the cache on sign-out.
    favouritesSynced: { name: 'favourites-synced', perUser: true, freshMs: 0, maxAgeMs: 365 * DAY },
    // The words of an unsent Create form (ADR-0153). Per account; no files or keys.
    createDraft: { name: 'create-draft', perUser: true, freshMs: 0, maxAgeMs: 7 * DAY },
    // Image or Video: what the Create tab opens on. Per account, wiped with the cache on sign-out.
    createType: { name: 'create-type', perUser: true, freshMs: 0, maxAgeMs: 365 * DAY },
    dialogueCast: { name: 'dialogue-cast', perUser: true, freshMs: 0, maxAgeMs: 365 * DAY },
    // The studio a person imported from the web's Film Studio export (ADR-0210). Per account; words only, no media.
    filmStudio: { name: 'film-studio', perUser: true, freshMs: 0, maxAgeMs: 90 * DAY },
    catalog: { name: 'catalog', perUser: false, freshMs: 10 * MINUTE, maxAgeMs: 7 * DAY },
} as const satisfies Record<string, CachePolicy>;

export interface CacheMeta {
    // True when the value came from the saved copy; false once the network has confirmed it.
    readonly fromCache: boolean;
    // Saved copy older than freshMs. Label it as saved, not live.
    readonly stale: boolean;
    readonly savedAt: number;
    readonly ageMs: number;
}

export interface SwrOptions<T> {
    readonly policy: CachePolicy;
    readonly userId?: string;
    readonly fetcher: () => Promise<T>;
    // Called with the saved copy first (when there is one), then with the fresh value.
    readonly onData?: (value: T, meta: CacheMeta) => void;
}

const PREFIX = 'veyrnox.cache.v1.';

interface Stored {
    readonly savedAt: number;
    readonly value: unknown;
}

export type CheckedRead = { state: 'absent' } | { state: 'present'; value: unknown; savedAt?: number } | { state: 'error' };

export interface Cache {
    readChecked?(policy: CachePolicy, userId?: string): Promise<CheckedRead>;
    swr<T>(options: SwrOptions<T>): Promise<{ readonly value: T; readonly meta: CacheMeta }>;
    read<T>(policy: CachePolicy, userId?: string): Promise<{ readonly value: T; readonly meta: CacheMeta } | null>;
    write<T>(policy: CachePolicy, value: T, userId?: string): Promise<void>;
    // Removes every saved copy. Called on sign-out and on account deletion.
    clear(live?: () => boolean): Promise<void>;
}

export function createCache(storage: CacheStorage, now: () => number = Date.now): Cache {
    function keyFor(policy: CachePolicy, userId?: string): string | null {
        if (!policy.perUser) return `${PREFIX}${policy.name}`;
        // A per-user entry with no user would be shared between accounts: refuse it.
        return userId ? `${PREFIX}${policy.name}.${userId}` : null;
    }

    async function read<T>(policy: CachePolicy, userId?: string) {
        const key = keyFor(policy, userId);
        if (!key) return null;
        let raw: string | null;
        try {
            raw = await storage.get(key);
        } catch {
            return null;
        }
        if (raw === null) return null;
        let stored: Stored;
        try {
            stored = JSON.parse(raw) as Stored;
        } catch {
            await storage.remove(key).catch(() => undefined);
            return null;
        }
        if (!stored || (policy.name === 'balance' && !isBalance(stored.value))) {
            await storage.remove(key).catch(() => undefined);
            return null;
        }
        const ageMs = now() - stored.savedAt;
        if (typeof stored.savedAt !== 'number' || ageMs < 0 || ageMs > policy.maxAgeMs) {
            await storage.remove(key).catch(() => undefined);
            return null;
        }
        const meta: CacheMeta = { fromCache: true, stale: ageMs >= policy.freshMs, savedAt: stored.savedAt, ageMs };
        return { value: stored.value as T, meta };
    }

    async function write<T>(policy: CachePolicy, value: T, userId?: string) {
        const key = keyFor(policy, userId);
        if (!key) return;
        if (policy.name === 'balance' && !isBalance(value)) return;
        const stored: Stored = { savedAt: now(), value };
        // A full or unavailable disk must never break the screen that has live data.
        await storage.set(key, JSON.stringify(stored)).catch(() => undefined);
    }

    async function swr<T>({ policy, userId, fetcher, onData }: SwrOptions<T>) {
        const saved = await read<T>(policy, userId);
        if (saved) {
            onData?.(saved.value, saved.meta);
            if (!saved.meta.stale) return saved;
        }
        try {
            const value = await fetcher();
            if (policy.name === 'balance' && !isBalance(value)) throw new ApiError(200, 'bad_response');
            await write(policy, value, userId);
            const meta: CacheMeta = { fromCache: false, stale: false, savedAt: now(), ageMs: 0 };
            onData?.(value, meta);
            return { value, meta };
        } catch (err) {
            // Offline or failing server: keep showing the saved copy, labelled. With no copy the error is the caller's.
            if (saved) return saved;
            throw err;
        }
    }

    async function clear(live: () => boolean = () => true) {
        const keys = await storage.keys().catch(() => [] as string[]);
        if (!live()) return;
        await Promise.all(keys.filter((k) => k.startsWith(PREFIX)).map((k) => live() ? storage.remove(k).catch(() => undefined) : undefined));
    }

    async function readChecked(policy: CachePolicy, userId?: string): Promise<CheckedRead> {
        const key = keyFor(policy, userId);
        if (!key) return { state: 'error' };
        let raw: string | null;
        try { raw = await storage.get(key); } catch { return { state: 'error' }; }
        if (raw === null) return { state: 'absent' };
        try {
            const entry = JSON.parse(raw);
            if (policy.name === 'balance' && !isBalance(entry?.value)) return { state: 'present', value: null };
            const age = now() - entry.savedAt;
            return typeof entry.savedAt === 'number' && age >= 0 && age <= policy.maxAgeMs
                ? { state: 'present', value: entry.value, savedAt: entry.savedAt } : { state: 'present', value: null };
        } catch { return { state: 'present', value: null }; }
    }
    return { swr, read, readChecked, write, clear };
}

// "just now", "5 min", "3 h", "2 d": the age part of the saved-copy label.
export function formatAge(ageMs: number): string {
    if (ageMs < MINUTE) return '';
    if (ageMs < HOUR) return `${Math.floor(ageMs / MINUTE)} min`;
    if (ageMs < DAY) return `${Math.floor(ageMs / HOUR)} h`;
    return `${Math.floor(ageMs / DAY)} d`;
}
