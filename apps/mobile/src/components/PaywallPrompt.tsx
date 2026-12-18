import { Platform } from 'react-native';
import { hasWaitingPanel, offerDismissed } from '../lib/offerDismissal';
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
    const [closing, setClosing] = useState(false);
    useEffect(() => {
        setClosing(false);
        setReason(null);
        const unsubscribe = subscribeCacheUser(() => setReason(null));
        const show = (value: PaywallReason | null) => () => { if (getCacheUser()) setReason(value); };
        const stops = [listenForOffer('plan', show(null)), listenForOffer('planSheet', show('plan')),
            listenForOffer('depleted', show('depleted')), listenForOffer('credits', show('low'))];
        return () => { unsubscribe(); stops.forEach(stop => stop()); };
    }, [generation]);
    function close() {
        const operation = getPurchaseSnapshot();
        if (operation.phase === 'store') return false;
        abortPreparing(operation.opId);
        if (Platform.OS === 'ios' && hasWaitingPanel()) setClosing(true);
        else setReason(null);
        return true;
    }
    if (!reason) return null;
    return <PaywallSheet reason={reason} visible={!closing} onDismiss={() => {
        setReason(null);
        setClosing(false);
        offerDismissed();
    }} onClose={close}
        onOptions={() => { if (close()) router.push('/credits'); }}
        onLegal={index => { if (close()) router.push(LEGAL_LINKS[index].route); }} />;
}
