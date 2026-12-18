import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { abortPreparing, getPurchaseSnapshot } from '../billing/storePurchaseStore';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { LEGAL_LINKS } from '../lib/account';
import { listenForOffer, type PaywallReason } from '../lib/paywallPrompt';
import { PaywallSheet } from './paywall/PaywallSheet';

export function PaywallPrompt() {
    const { generation } = useAuth();
    const router = useRouter();
    const [reason, setReason] = useState<PaywallReason | null>(null);
    useEffect(() => {
        setReason(null);
        const unsubscribe = subscribeCacheUser(() => setReason(null));
        const stop = listenForOffer((_, offer) => {
            if (getCacheUser()) setReason(offer === 'plan' ? null : offer === 'planSheet' ? 'plan' : offer === 'depleted' ? 'depleted' : 'low');
        });
        return () => { unsubscribe(); stop(); };
    }, [generation]);
    function close() {
        const operation = getPurchaseSnapshot();
        if (operation.phase === 'store') return false;
        abortPreparing(operation.opId);
        setReason(null);
        return true;
    }
    if (!reason) return null;
    return <PaywallSheet reason={reason} onClose={close}
        onOptions={() => { if (close()) router.push('/credits'); }}
        onLegal={index => { if (close()) router.push(LEGAL_LINKS[index].route); }} />;
}
