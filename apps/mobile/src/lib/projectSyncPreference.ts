import { getCacheUser, userDocStorage } from './appCache';
import { isId, isSyncChoiceKey, ownerChoicePrefix, plainChoiceKey } from './projectSyncKeys';

/** 'unknown' means the choice could not be read. Callers send only when it is 'on'. */
export type ProjectSync = 'on' | 'off' | 'unknown';
type Listener = (projectId: string, sync: ProjectSync) => void;

const listeners = new Set<Listener>();
export function subscribeProjectSync(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function ownChoice(raw: string, owner: string, projectId: string): ProjectSync {
    try {
        const value = JSON.parse(raw);
        if (value?.owner !== owner || value.projectId !== projectId) return 'unknown';
        return value.mode === 'sync' ? 'on' : value.mode === 'local-only' ? 'off' : 'unknown';
    } catch { return 'unknown'; }
}

export async function projectSync(projectId: string): Promise<ProjectSync> {
    const owner = getCacheUser();
    if (!isId(owner) || !isId(projectId)) return 'unknown';
    try {
        const own = await userDocStorage.get(ownerChoicePrefix(owner) + projectId);
        // Older versions wrote a plain record without an account. It counts for everyone who has no record of their own.
        const plain = own === null ? await userDocStorage.get(plainChoiceKey(projectId)) : null;
        if (getCacheUser() !== owner) return 'unknown';
        if (own !== null) return ownChoice(own, owner, projectId);
        return plain === null ? 'on' : plain === 'local-only' ? 'off' : 'unknown';
    } catch { return 'unknown'; }
}

export async function setProjectSync(projectId: string, enabled: boolean): Promise<void> {
    const owner = getCacheUser();
    if (!isId(owner) || !isId(projectId)) throw new Error('no_account');
    const changed = (sync: ProjectSync) => { if (getCacheUser() === owner) listeners.forEach(listener => listener(projectId, sync)); };
    try {
        await userDocStorage.set(ownerChoicePrefix(owner) + projectId, JSON.stringify({ owner, projectId, mode: enabled ? 'sync' : 'local-only' }));
    } catch (error) { changed('unknown'); throw error; }
    if (getCacheUser() !== owner) throw new Error('account_changed');
    changed(enabled ? 'on' : 'off');
}

/** Account deletion only. Plain records carry no account, so they stay. */
export async function eraseProjectSyncChoices(owner: string): Promise<void> {
    if (!isId(owner)) return;
    const keys = await userDocStorage.keys();
    for (const key of keys) if (isSyncChoiceKey(key) && key.startsWith(ownerChoicePrefix(owner))) await userDocStorage.remove(key);
}
