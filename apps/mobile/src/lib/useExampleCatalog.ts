import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { fetchAllCatalog, type CatalogModel } from './media';

type Snapshot = { models: CatalogModel[]; expires: number };
let snapshot: Snapshot | undefined;
let pending: Promise<Snapshot> | undefined;
let session = 0;
export function clearExampleCatalog() {
    session++;
    snapshot = pending = undefined;
}
subscribeCacheUser(clearExampleCatalog);

export function exampleCatalog() {
    if (snapshot && snapshot.expires > Date.now()) return Promise.resolve(snapshot);
    if (pending) return pending;
    const started = session;
    pending = fetchAllCatalog({ freshOnly: true }).then(models => {
        const result = { models, expires: Date.now() + 300_000 };
        if (started === session && models.length) snapshot = result;
        return result;
    }).finally(() => { if (started === session) pending = undefined; });
    return pending;
}

export function useExampleCatalog(enabled: boolean) {
    const [models, setModels] = useState<CatalogModel[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let live = true;
        let timer: ReturnType<typeof setTimeout>;
        const stop = subscribeCacheUser(() => { live = false; setModels([]); });
        void exampleCatalog().then(result => {
            const remaining = result.expires - Date.now();
            if (!live || remaining <= 0) return;
            setModels(result.models);
            timer = setTimeout(() => setModels([]), remaining);
        }).catch(() => { if (live) setModels([]); });
        return () => { live = false; stop(); clearTimeout(timer); };
    }, [enabled]);
    return enabled ? models : [];
}
