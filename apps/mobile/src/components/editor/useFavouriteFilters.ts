import { useEffect, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { FILTERS, type FilterId } from '../../lib/editorFilterCatalogue';

const SLOT = 'veyrnox.editorFavouriteFilters.v1';
const save = (ids: readonly FilterId[]) => { SecureStore.setItemAsync(SLOT, JSON.stringify(ids)).catch(() => {}); };
const known = new Set<string>(FILTERS.map(filter => filter.id));

/** The filters with a heart, kept on this phone. A phone that cannot store them keeps them until the editor closes. */
export function useFavouriteFilters(): readonly [readonly FilterId[], (id: FilterId) => void] {
    const [ids, setIds] = useState<readonly FilterId[]>([]);
    // A heart tapped before the saved ones have loaded waits for them, so it never replaces them.
    const early = useRef<readonly FilterId[] | null>([]);
    useEffect(() => {
        let open = true;
        void SecureStore.getItemAsync(SLOT).then(text => JSON.parse(text ?? '[]') as unknown).catch(() => []).then(value => {
            if (!open) return;
            const saved = Array.isArray(value) ? value.filter((id): id is FilterId => known.has(id)) : [], added = (early.current ?? []).filter(id => !saved.includes(id));
            early.current = null; setIds([...saved, ...added]);
            if (added.length) save([...saved, ...added]);
        });
        return () => { open = false; };
    }, []);
    const toggle = (id: FilterId) => {
        const next = ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
        setIds(next);
        if (early.current) early.current = next; else save(next);
    };
    return [ids, toggle];
}
