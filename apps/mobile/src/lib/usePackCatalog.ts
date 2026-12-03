import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { ApiClient } from './api';
import { parsePackCatalog, type PackCatalogRow } from './billing';

export function usePackCatalog(api: Pick<ApiClient, 'request'>) {
    const [catalog, setCatalog] = useState<readonly PackCatalogRow[]>([]);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let live = true;
        setStatus('loading');
        api.request<unknown>(`/api/credit-packs?channel=${Platform.OS === 'android' ? 'android' : 'ios'}`).then(
            value => { if (live) { setCatalog(parsePackCatalog(value)); setStatus('ready'); } },
            () => { if (live) { setCatalog([]); setStatus('error'); } },
        );
        return () => { live = false; };
    }, [api, attempt]);
    const retry = useCallback(() => setAttempt(n => n + 1), []);
    return { catalog, status, retry };
}
