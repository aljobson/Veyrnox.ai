import { Text as StatusText } from './ui/Text';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useBilling } from '../billing/BillingProvider';
import { useOnPlanConfirmed } from '../billing/useServerCatchUp';
import { heldPlanText } from './paywall/pendingPlanText';
import { StorePrice } from './paywall/PlanPrice';
import { TrialTimeline } from './paywall/TrialTimeline';
import { runExclusiveRestore } from '../billing/storePurchaseStore';
import { paidPublishPackages, subscriptionDays } from '../billing/paidOffer';
import { acceptOffer } from '../billing/acceptedOffer';
import { touchTarget } from '../lib/a11y';
import { renewalTerms, toDisplayPackages } from '../lib/billing';
import { cadenceValueLines } from '../lib/creditOffers';
import { t } from '../lib/i18n';
import { defaultCadence } from '../lib/planCadence';
import { trialThenLine } from '../lib/trialCopy';
import { useAnnouncement } from '../lib/useAnnouncement';
import { VeyCardPeek, peekRoom } from './VeyCardPeek';
import { colors } from '../theme';

export type LockedFeature = 'calendar' | 'analytics' | 'inbox' | 'ads' | 'commerce';
const store = Platform.OS === 'ios' ? 'ios' : 'android';

// ADR-0162: what a free account sees where the web shows an "Unlock ..." card. The price is the store's own, weekly,
// monthly and annual, read from RevenueCat; there is no link to a web checkout (ADR-0109). `onUnlocked` runs
// when the server has the plan, a few seconds after the store does, so the screen's next read is not refused again.
export function UnlockCard({ feature, onUnlocked, onBusy }: { feature: LockedFeature; onUnlocked: () => void; onBusy?: (busy: boolean) => void }) {
    const { status, offerings, canPurchase, canRestore, publishActive, publishConfirmed, purchase, restore } = useBilling();
    const router = useRouter();
    const [selected, setSelected] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    useEffect(() => { onBusy?.(busy); }, [busy, onBusy]);
    useOnPlanConfirmed(publishConfirmed, onUnlocked);

    // Only a known Publish plan with verified store terms is offered.
    const paidPackages = paidPublishPackages(offerings?.all.publish?.availablePackages ?? []);
    const trialIds = new Set(paidPackages.filter(pkg => subscriptionDays(pkg.product) === 3).map(pkg => pkg.product.identifier));
    const plans = toDisplayPackages(paidPackages).map(plan => ({ ...plan, trialDays: trialIds.has(plan.productId) ? 3 : null })).filter((p) => p.interval !== null);
    const chosen = plans.find((p) => p.id === (selected ?? plans.find((x) => x.interval === defaultCadence(plans))?.id)) ?? null;
    const trialThen = trialThenLine(chosen);
    const canBuy = status === 'ready' && plans.length > 0;

    useAnnouncement(t(`unlock.${feature}.body`), { onMount: true });

    async function subscribe() {
        const pkg = paidPackages.find((p) => p.identifier === chosen?.id);
        if (!pkg || busy) return;
        setBusy(true);
        setMessage(null);
        try {
            const accepted = acceptOffer(pkg, 'publish', null);
            if (!accepted) throw new Error('offer_unavailable');
            const result = await purchase(pkg, undefined, accepted);
            if (result === 'purchased') {
                setMessage(t('unlock.purchased'));
            } else if (result === 'pending') {
                setMessage(heldPlanText(pkg.product.identifier));
            }
        } catch (error) {
            setMessage(t(error instanceof Error && error.message === 'purchase_busy' ? 'paywallOffer.busy' : 'unlock.failed'));
        } finally {
            setBusy(false);
        }
    }

    async function onRestore() {
        if (busy) return;
        setBusy(true);
        try {
            // Shares the purchase lock and unlocks only when this account's own entitlement proves it.
            // Only a Publish entitlement counts here: a restore that found only Generation is not "Restored".
            const verdict = await runExclusiveRestore(lease => restore(lease, 'publish'));
            if (verdict === 'stale') return; // The account changed while it ran: this card no longer speaks for it.
            if (verdict === 'restored') {
                setMessage(t('unlock.restored'));
                if (publishConfirmed) onUnlocked(); // Otherwise the server is still behind and the screen loads when it is not.
            } else {
                setMessage(t(verdict === 'none' ? 'paywallOffer.none' : verdict === 'busy' ? 'paywallOffer.busy' : 'paywallOffer.restorePending'));
            }
        } catch {
            setMessage(t('unlock.restoreFailed'));
        } finally {
            setBusy(false);
        }
    }

    return (
        <View style={styles.card}>
            <Text style={styles.title} accessibilityRole="header">{t(`unlock.${feature}.title`)}</Text>
            <Text style={styles.body}>{t(`unlock.${feature}.body`)}</Text>
            {status === 'loading' ? (
                <ActivityIndicator color={colors.accent} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            ) : publishActive ? (
                <Text style={styles.body}>{t('unlock.active')}</Text>
            ) : !canBuy ? (
                <Text style={styles.muted}>{t('unlock.unavailable')}</Text>
            ) : (
                <>
                    <View style={styles.plans}>
                        {plans.map((p) => (
                            <Pressable key={p.id} accessibilityRole="button" accessibilityState={{ selected: chosen?.id === p.id }} style={[styles.plan, touchTarget, chosen?.id === p.id && [styles.planOn, { marginTop: peekRoom(72) }]]} onPress={() => setSelected(p.id)}>
                                {chosen?.id === p.id ? <VeyCardPeek width={72} /> : null}
                                <View style={styles.planInfo}>
                                    <View style={styles.planLabel}>
                                        <Text style={[styles.planName, chosen?.id === p.id && styles.planOnText]}>{p.interval ? t(`unlock.plan.${p.interval}`) : p.title}</Text>
                                        {plans.length > 1 && p.interval === 'year' ? <View style={[styles.recommended, chosen?.id === p.id && styles.recommendedOn]}><Text style={[styles.recommendedText, chosen?.id === p.id && styles.recommendedOnText]}>{t('paywallOffer.recommended')}</Text></View> : null}
                                    </View>
                                    {p.interval ? <StorePrice price={p.priceString} interval={p.interval} size="title1" ink={chosen?.id === p.id ? colors.accentInk : colors.text} /> : null}
                                    {cadenceValueLines(p, plans).map(line => <Text key={line} style={[styles.muted, chosen?.id === p.id && styles.planOnText]}>{line}</Text>)}
                                </View>
                            </Pressable>
                        ))}
                    </View>
                    {chosen?.interval ? <TrialTimeline plan={{ ...chosen, interval: chosen.interval }} /> : null}
                    {trialThen ? <Text style={styles.planName}>{trialThen}</Text> : null}
                    {chosen?.interval ? <Text accessibilityLanguage="en" style={styles.muted}>{renewalTerms(chosen.interval, chosen.priceString, store)}</Text> : null}
                    {!canPurchase ? <Text style={styles.muted}>{t('unlock.notOpen')}</Text> : null}
                    <Pressable accessibilityRole="button" disabled={!canPurchase || busy || !chosen} accessibilityState={{ disabled: !canPurchase || busy || !chosen }} style={[styles.button, touchTarget, (!canPurchase || busy || !chosen) && styles.off]} onPress={subscribe}>
                        {busy ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.buttonText}>{chosen?.trialDays === 3 ? t('credits.hardPaywall.buyTrial', { days: '3' }) : t('unlock.subscribe')}</Text>}
                    </Pressable>
                </>
            )}
            {message ? <StatusText variant="inherit" style={styles.muted} accessibilityLiveRegion="polite">{message}</StatusText> : null}
            <View style={styles.links}>
                {status === 'ready' ? (
                    <Pressable accessibilityRole="button" disabled={busy || !canRestore} style={[styles.link, touchTarget, !canRestore && styles.off]} onPress={onRestore}>
                        <Text style={styles.linkText}>{t('unlock.restore')}</Text>
                    </Pressable>
                ) : null}
                <Pressable accessibilityRole="link" style={[styles.link, touchTarget]} onPress={() => router.push('/legal/terms')}><Text style={styles.linkText}>{t('plan.terms')}</Text></Pressable>
                <Pressable accessibilityRole="link" style={[styles.link, touchTarget]} onPress={() => router.push('/legal/privacy')}><Text style={styles.linkText}>{t('plan.privacy')}</Text></Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 18, gap: 10 },
    title: { color: colors.text, fontSize: 20, fontWeight: '700' },
    body: { color: colors.body, fontSize: 15 },
    muted: { color: colors.muted, fontSize: 13 },
    plans: { gap: 8 },
    plan: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
    planOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    planInfo: { flex: 1, gap: 2 },
    planLabel: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    // The chosen card is filled with the accent, so its badge swaps the two colours to stay readable.
    recommended: { backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
    recommendedOn: { backgroundColor: colors.accentInk },
    recommendedText: { color: colors.accentInk, fontSize: 12, fontWeight: '600' },
    recommendedOnText: { color: colors.accent },
    planName: { color: colors.text, fontSize: 16, fontWeight: '600' },
    planOnText: { color: colors.accentInk },
    button: { backgroundColor: colors.accent, borderRadius: 12, alignItems: 'center', paddingVertical: 14 },
    off: { opacity: 0.4 },
    buttonText: { color: colors.accentInk, fontWeight: '700', fontSize: 16 },
    links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 20 },
    link: { alignItems: 'center' },
    linkText: { color: colors.muted, textDecorationLine: 'underline' },
});
