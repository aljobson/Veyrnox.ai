import { useEffect, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { FILTERS, type FilterId } from '../../lib/editorFilterCatalogue';

const SLOT = 'veyrnox.editorFavouriteFilters.v1';
const known = new Set<string>(FILTERS.map(filter => filter.id));

/** The filters with a heart, kept on this phone. A phone that cannot store them keeps them until the editor closes. */
export function useFavouriteFilters(): readonly [readonly FilterId[], (id: FilterId) => void] {
    const [ids, setIds] = useState<readonly FilterId[]>([]);
    useEffect(() => {
        let open = true;
        void SecureStore.getItemAsync(SLOT).then(text => {
            const saved: unknown = text ? JSON.parse(text) : [];
            if (open && Array.isArray(saved)) setIds(saved.filter((id): id is FilterId => known.has(id)));
        }).catch(() => {});
        return () => { open = false; };
    }, []);
    const toggle = (id: FilterId) => {
        const next = ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
        setIds(next);
        SecureStore.setItemAsync(SLOT, JSON.stringify(next)).catch(() => {});
    };
    return [ids, toggle];
}
