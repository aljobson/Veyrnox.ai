import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useHandoffScope } from '../../lib/useHandoffScope';
import type { createHandoff } from '../../lib/createHandoff';
import type { CatalogModel } from '../../lib/media';

export type CreateRoute = ReturnType<typeof createHandoff>;

// "Change model" on the Create form: picking another model reopens the form on it, carrying the words, settings and
// files typed or added so far. The draft is saved first, and a blur or account change in between cancels the switch.
// A switch that fails (navigation refused, say) leaves the form as it was and calls onFail, so the person is told.
// The Create tab passes openEntry: it shows the new model in place, because replacing the route would leave the tab.
// `locked` (a run or an upload is going) closes the list, so it does not come back open when that ends.
export function useModelSwitch(flush: () => Promise<void>, onFail: () => void, openEntry?: (route: CreateRoute) => void, locked = false) {
    const router = useRouter();
    const beginHandoff = useHandoffScope();
    const [picking, setPicking] = useState(false);
    const toggle = useCallback(() => setPicking(open => !open), []), close = useCallback(() => setPicking(false), []);
    useEffect(() => { if (locked) setPicking(false); }, [locked]);
    const change = useCallback(async (current: CatalogModel, target: CatalogModel | undefined, route: (target: CatalogModel) => CreateRoute) => {
        setPicking(false);
        if (!target || target.id === current.id) return;
        const valid = beginHandoff();
        try {
            await flush();
            if (!valid()) return;
            if (openEntry) openEntry(route(target)); else router.replace(route(target));
        } catch {
            if (valid()) onFail();
        }
    }, [beginHandoff, flush, router, onFail, openEntry]);
    return { picking, toggle, close, change };
}
