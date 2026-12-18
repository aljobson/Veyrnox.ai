import { getCacheUser, subscribeCacheUser, userDocStorage } from '../appCache';

let generation = 0;
let writes = Promise.resolve();
subscribeCacheUser(() => { generation++; });
const slot = (owner: string) => 'song-idea-' + encodeURIComponent(owner);

export async function readSongIdea(owner: string) {
    const epoch = generation;
    if (owner !== getCacheUser()) return null;
    try {
        const raw = await userDocStorage.get(slot(owner));
        if (raw === null) return null;
        const value = JSON.parse(raw);
        return epoch === generation && owner === getCacheUser() && value?.owner === owner && typeof value.prompt === 'string'
            ? { prompt: value.prompt as string, modelId: typeof value.modelId === 'string' ? value.modelId as string : null } : undefined;
    } catch { return undefined; }
}

export function keepSongIdea(owner: string, prompt: string, modelId: string) {
    const epoch = generation;
    const current = () => epoch === generation && owner === getCacheUser();
    const result = writes.then(async () => {
        if (!current()) return false;
        if (await readSongIdea(owner) === undefined || !current()) return false;
        const key = slot(owner);
        await userDocStorage.set(key, JSON.stringify({ owner, prompt, modelId }));
        if (!current()) { await userDocStorage.remove(key); return false; }
        const saved = await readSongIdea(owner);
        return saved?.prompt === prompt && saved.modelId === modelId && current();
    }).catch(() => false);
    writes = result.then(() => undefined);
    return result;
}
