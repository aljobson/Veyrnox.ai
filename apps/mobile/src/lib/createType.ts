import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache } from './cache';

// Image or Video: what the Create tab opens on. Per account and only on this phone; Song and Music Video have their own pages.
export type FormType = 'image' | 'video';
export const isFormType = (value: unknown): value is FormType => value === 'image' || value === 'video';

export async function readCreateType(cache: Cache = appCache, userId: string | undefined = getCacheUser()): Promise<FormType> {
    if (!userId) return 'image';
    const saved = await cache.read<unknown>(POLICIES.createType, userId).catch(() => null);
    return isFormType(saved?.value) ? saved.value : 'image';
}
export async function rememberCreateType(type: FormType, cache: Cache = appCache, userId: string | undefined = getCacheUser()): Promise<void> {
    if (userId) await cache.write(POLICIES.createType, type, userId).catch(() => undefined);
}
