import { resolvePaidPlans } from '../../billing/paidOffer';
import { usePackCatalog } from '../../lib/usePackCatalog';
import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { CatalogList, kindTitleKey } from '../../components/CatalogList';
import { PlanCards } from '../../components/credits/PlanCards';
import { PlanCatalogNotice } from '../../components/credits/PlanCatalogNotice';
import { PurchaseState } from '../../components/credits/PurchaseState';
import { PackCard, PackTaxNote } from '../../components/credits/PackCard';
import { Button, Chip, Text, themedStyles, useThemedStyles } from '../../components/ui';
import { useAuth } from '../../auth/AuthProvider';
import { useBilling } from '../../billing/BillingProvider';
import { generationPackages, webParityPacks, toDisplayPackages } from '../../lib/billing';
import { usePlanCatalog } from '../../lib/usePlanCatalog';
import { bestPackId, packSavingPercent } from '../../lib/creditOffers';
import { priceLines } from '../../lib/catalogPages';
import { plural, t } from '../../lib/i18n';
import { ds } from '../../theme';

// What each model costs, in credits, from the public catalogue (read-only). It shows prices only: credits are
// bought in the store, and nothing on this screen links anywhere to buy them.
export default function Pricing() {
    const styles = useThemedStyles(sheets), billing = useBilling(), { api } = useAuth();
    const { catalog, status: catalogStatus, retry: retryCatalog } = usePlanCatalog(api);
    const plans = useMemo(() => {
        const packages = generationPackages(billing.offerings);
        const trials = resolvePaidPlans(packages, catalog).plans.filter(plan => plan.trialDays === 3);
        return toDisplayPackages(packages).filter(p => p.generationPlan).map(plan => ({
            ...plan, id: plan.productId, trialDays: trials.some(t => t.productId === plan.productId) ? 3 : null, trialCredits: trials.find(t => t.productId === plan.productId)?.trialCredits,
        }));
    }, [billing.offerings, catalog]);
    const { catalog: packCatalog, status: packCatalogStatus, retry: retryPackCatalog } = usePackCatalog(api);
    const packs = useMemo(() => webParityPacks(toDisplayPackages(billing.offerings?.all.credits?.availablePackages ?? [], packCatalog)), [billing.offerings, packCatalog]);
    const offersUnavailable = billing.status === 'unavailable' || (billing.status === 'ready' && packCatalogStatus === 'error') || (billing.status === 'ready' && packCatalogStatus === 'ready' && plans.length === 0 && packs.length === 0);
    const retryOffers = () => { retryPackCatalog(); billing.retryOfferings(); void billing.refreshSales(); };
    return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: t('prc.title') }} />
        {billing.status === 'loading' || (billing.status === 'ready' && packCatalogStatus === 'loading') ? <PurchaseState kind="loading" text={t('common.loading')} /> : null}
        {offersUnavailable ? <PurchaseState kind="unavailable" text={`${t('credits.subscriptions.unavailable')} ${t('credits.unavailable')}`}>
            <Button variant="secondary" label={t('credits.hardPaywall.retry')} onPress={retryOffers} />
        </PurchaseState> : null}
        {billing.status === 'ready' && plans.length > 0 ? <View style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('creditsPage.subscriptions')}</Text>
            <PlanCatalogNotice status={catalogStatus} onRetry={retryCatalog} />
            <PlanCards readOnly plans={plans} packs={packs} credits={new Map(catalog.map(p => [p.id, p.credits]))} />
        </View> : null}
        {billing.status === 'ready' && packs.length > 0 ? <View style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('creditsPage.packs')}</Text>
            {packs.map(pack => <PackCard key={pack.id} pack={pack} readOnly best={bestPackId(packs) === pack.id} saving={packSavingPercent(pack, packs)} />)}
            <PackTaxNote />
        </View> : null}
        <CatalogList includeGated render={g => <>
            <Text variant="title3" accessibilityRole="header">{t(kindTitleKey(g.kind))}</Text>
            {g.models.map(m => <View key={m.id} style={styles.row}>
                <View style={styles.name}><Text variant="bodyStrong">{m.name}</Text>{m.gated ? <Chip label={t('creditsPage.premium')} /> : null}</View>
                <View style={styles.prices}>{priceLines(m).map(p => <Text key={p.seconds ?? 'one'} variant="footnote" tone="warning">
                    {p.seconds ? plural('prc.perClip', p.credits, { seconds: p.seconds }) : plural('prc.each', p.credits)}
                </Text>)}</View>
            </View>)}
        </>} />
        <Text variant="footnote" tone="secondary">{t('prc.refund')}</Text>
    </ScrollView>;
}
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg }, content: { padding: ds.space.lg, paddingBottom: ds.space.huge, gap: ds.space.lg },
    section: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: p.borderSubtle, paddingTop: ds.space.lg, gap: ds.space.md },
    row: { minHeight: 44, flexDirection: 'row', justifyContent: 'space-between', gap: ds.space.md, backgroundColor: p.bgElevated1, borderColor: p.borderSubtle, borderWidth: StyleSheet.hairlineWidth, borderRadius: ds.radius.lg, padding: ds.space.md },
    name: { flex: 1, gap: ds.space.sm }, prices: { alignItems: 'flex-end', flexShrink: 1 },
}));
