import { useEffect, useRef, useState } from 'react';
import type { ApiClient } from './api';
import { getCacheUser, subscribeCacheUser } from './appCache';
import { brandStore } from './publishBrand';
import { fetchAccounts, type PublishRole } from './publish';
import { hasPublishPlan } from './publishDashboard';

export const publishScope = () => JSON.stringify([getCacheUser() ?? null, brandStore.get()]);

// `paid` is null when it could not be read, so a screen never tells a paying person to buy the plan.
export interface PublishAccess { readonly role: PublishRole; readonly paid: boolean | null }

export const usePublishRole = (api: ApiClient): PublishRole | null => usePublishAccess(api)?.role ?? null;

export function usePublishAccess(api: ApiClient): PublishAccess | null {
    const currentApi = useRef(api);
    currentApi.current = api;
    const [answer, setAnswer] = useState<{ api: ApiClient; scope: string; access: PublishAccess } | null>(null);
    useEffect(() => {
        let generation = 0, live = true;
        const load = () => {
            const version = ++generation, scope = publishScope();
            setAnswer(null);
            const valid = () => live && version === generation && scope === publishScope() && api === currentApi.current;
            Promise.resolve().then(() => fetchAccounts(api)).then(
                state => { if (valid()) setAnswer({ api, scope, access: { role: state.brandRole, paid: hasPublishPlan(state) } }); },
                () => { if (valid()) setAnswer({ api, scope, access: { role: 'viewer', paid: null } }); },
            );
        };
        const userOff = subscribeCacheUser(load), brandOff = brandStore.subscribe(load);
        load();
        return () => { live = false; generation++; userOff(); brandOff(); };
    }, [api]);
    return answer?.api === api && answer.scope === publishScope() ? answer.access : null;
}
