import { useEffect, useState } from 'react';
import { subscribeCacheUser } from './appCache';
import { fetchAllCatalog, type CatalogModel } from './media';

type Snapshot = { models: CatalogModel[]; expires: number };
const FRESH_MS = 300_000;
const RETRY_MS = 3_000;
const RETRIES = 3;
// Mounted offers share one answer while it is fresh. The server marks the first list after a quiet spell as stale and
// refreshes it behind that response, so an empty answer is never kept: the next ask gets the live prices.
let shared: { answer: Promise<Snapshot>; expires: number } | undefined;
export function clearExampleCatalog() {
    shared = undefined;
}
subscribeCacheUser(clearExampleCatalog);

export function exampleCatalog() {
    if (shared && Date.now() < shared.expires) return shared.answer;
    const next = {
        expires: Infinity,
        answer: fetchAllCatalog({ freshOnly: true })
            .then(models => ({ models, expires: models.length ? Date.now() + FRESH_MS : 0 }))
            .catch(() => ({ models: [], expires: 0 }))
            .then(snapshot => { next.expires = snapshot.expires; return snapshot; }),
    };
    shared = next;
    return next.answer;
}

export function useExampleCatalog(enabled: boolean) {
    const [models, setModels] = useState<CatalogModel[]>([]);
    useEffect(() => {
        if (!enabled) { setModels([]); return; }
        let live = true;
        let timer: ReturnType<typeof setTimeout>;
        const stop = subscribeCacheUser(() => { live = false; clearTimeout(timer); setModels([]); });
        async function load(retries: number) {
            const result = await exampleCatalog();
            if (!live) return;
            const remaining = result.expires - Date.now();
            if (remaining > 0) {
                setModels(result.models);
                // An expired price leaves the screen before the next one is asked for.
                timer = setTimeout(() => { setModels([]); void load(RETRIES); }, remaining);
            } else if (retries > 0) timer = setTimeout(() => void load(retries - 1), RETRY_MS);
        }
        void load(RETRIES);
        return () => { live = false; stop(); clearTimeout(timer); };
    }, [enabled]);
    return enabled ? models : [];
}
