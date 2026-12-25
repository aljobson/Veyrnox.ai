import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache } from './cache';

// Image or Video: what the Create tab opens on. Per account and only on this phone; Song and Music Video have their own pages.
export type FormType = 'image' | 'video';
export const isFormType = (value: unknown): value is FormType => value === 'image' || value === 'video';

// The Song and Music Video pages ask the Create tab for Image or Video: they have no models of their own to choose from.
// The one Create box sends the words along (ADR-0406).
export interface RequestedType { readonly type: FormType; readonly words: string }
let requested: RequestedType | null = null;
const listeners = new Set<() => void>();
export function requestCreateType(type: FormType, words = ''): void { requested = { type, words }; listeners.forEach(fn => fn()); }
/** The type that was asked for, once. */
export function takeRequestedCreateType(): RequestedType | null { const taken = requested; requested = null; return taken; }
export function subscribeRequestedCreateType(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }

export async function readCreateType(cache: Cache = appCache, userId: string | undefined = getCacheUser()): Promise<FormType> {
    if (!userId) return 'image';
    const saved = await cache.read<unknown>(POLICIES.createType, userId).catch(() => null);
    return isFormType(saved?.value) ? saved.value : 'image';
}
export async function rememberCreateType(type: FormType, cache: Cache = appCache, userId: string | undefined = getCacheUser()): Promise<void> {
    if (userId) await cache.write(POLICIES.createType, type, userId).catch(() => undefined);
}
