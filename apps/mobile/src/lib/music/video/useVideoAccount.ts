import { useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser, subscribeCacheUser } from '../../appCache';
import { markSpend, publishBalance } from '../../balanceEvents';
import type { ApiClient } from '../../api';
import { videoGateway } from './client';
import type { VideoGateway } from './types';

export interface VideoAccount { readonly account: string; readonly gateway: VideoGateway; readonly api: ApiClient }
/** The signed-in account with a gateway bound to it. Null while the session is being read or after it ended. */
export function useVideoAccount(): VideoAccount | null {
    const { api } = useAuth();
    const account = useSyncExternalStore(subscribeCacheUser, getCacheUser, getCacheUser);
    return useMemo(() => (account ? { account, api, gateway: videoGateway(api, account) } : null), [account, api]);
}
/** Credits moved, or may have: every balance on screen reads again. */
export function refreshBalance(api: Pick<ApiClient, 'getBalance'>, account: string): void {
    // The action was accepted: the paywall gate must not judge the result screen before the read below lands, if ever.
    markSpend();
    void api.getBalance().then(value => { if (getCacheUser() === account) publishBalance(account, value.balance); }).catch(() => undefined);
}
