import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { fetchAllCatalog, type CatalogModel } from './media';

type Snapshot = { models: CatalogModel[]; expires: number };
// Each session owns one attempt, including failed and empty responses. Expiry
// removes examples locally. It never triggers another request on offer reopen.
let request: Promise<Snapshot> | undefined;
export function clearExampleCatalog() {
    request = undefined;
}
subscribeCacheUser(clearExampleCatalog);

export function exampleCatalog() {
    request ??= fetchAllCatalog({ freshOnly: true })
        .then(models => ({ models, expires: Date.now() + 300_000 }))
        .catch(() => ({ models: [], expires: 0 }));
    return request;
}

export function useExampleCatalog(enabled: boolean) {
    const [models, setModels] = useState<CatalogModel[]>([]);
    useEffect(() => {
        if (!enabled) { setModels([]); return; }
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
