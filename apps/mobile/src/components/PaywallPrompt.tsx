import { Platform } from 'react-native';
import { hasWaitingPanel, offerDismissed, offerNavigated } from '../lib/offerDismissal';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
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
    const navigating = useRef(false);
    function close(forNavigation = false) {
        const operation = getPurchaseSnapshot();
        if (operation.phase === 'store') return false;
        abortPreparing(operation.opId);
        navigating.current = forNavigation;
        if (Platform.OS === 'ios' && hasWaitingPanel()) setClosing(true);
        else setReason(null);
        return true;
    }
    function navigate(push: () => void) {
        if (!close(true)) return;
        offerNavigated();
        push();
    }
    if (!reason) return null;
    return <PaywallSheet reason={reason} visible={!closing} onDismiss={() => {
        setReason(null);
        setClosing(false);
        if (!navigating.current) offerDismissed();
    }} onClose={() => close()}
        onOptions={() => navigate(() => router.push('/credits'))}
        onLegal={index => navigate(() => router.push(LEGAL_LINKS[index].route))} />;
}
