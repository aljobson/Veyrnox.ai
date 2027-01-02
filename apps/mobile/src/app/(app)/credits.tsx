import { usePackCatalog } from '../../lib/usePackCatalog';
import { router } from 'expo-router';
import { Text, Button, themedStyles, useThemedStyles } from '../../components/ui';
import { Link, Stack, useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { useBilling } from '../../billing/BillingProvider';
import { useStorePurchase } from '../../billing/useStorePurchase';
import { useOnPlanConfirmed } from '../../billing/useServerCatchUp';
import { useRereadOnReturn } from '../../billing/useRereadOnReturn';
import { getPurchaseSnapshot, type PurchaseOutcome } from '../../billing/storePurchaseStore';
import { chooseOnCadence, paidOnlyTerms, resolvePaidPlans, packageForPlan } from '../../billing/paidOffer';
import { acceptOffer } from '../../billing/acceptedOffer';
import { LEGAL_LINKS } from '../../lib/account';
import {
    webParityPacks,
    generationPackages,
    renewalTerms,
    type Interval,
    toDisplayPackages,
} from '../../lib/billing';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { VeyCardPeek } from '../../components/VeyCardPeek';
import { ReceiptSlip } from '../../components/ReceiptSlip';
import { englishRun } from '../../components/paywall/OfferSummary';
import { BalanceCard } from '../../components/credits/BalanceCard';
import { CheckInEntry } from '../../components/credits/CheckInEntry';
import { PackCard, PackTaxNote } from '../../components/credits/PackCard';
import { PlanCards } from '../../components/credits/PlanCards';
import { CADENCE_COPY, defaultCadence } from '../../lib/planCadence';
import { trialThenLine } from '../../lib/trialCopy';
import { PlanCatalogNotice } from '../../components/credits/PlanCatalogNotice';
import { PurchaseState } from '../../components/credits/PurchaseState';
import { PurchaseOutcomeState } from '../../components/credits/PurchaseOutcomeState';
import { ChargedPackNotice } from '../../components/credits/ChargedPackNotice';
import { UnconfirmedPackNotice } from '../../components/credits/UnconfirmedPackNotice';
import { usePlanCatalog } from '../../lib/usePlanCatalog';
import { CurrentPlanCard } from '../../components/credits/CurrentPlanCard';
import { useBalanceDetails } from '../../lib/useBalance';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { publishBalance } from '../../lib/balanceEvents';
import { bestPackId, packSavingPercent, planName, typicalCosts } from '../../lib/creditOffers';
import { fetchCatalog } from '../../lib/media';
import { ApiError } from '../../lib/api';
import { cancelSubscription, canChangeInStore, creditsRemoved, planFingerprint, readSubscription, subscriptionErrorKey, visibleSubscription, type CancelMode, type CreditSubscription } from '../../lib/creditSubscription';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';

const store = Platform.OS === 'ios' ? 'ios' : 'android';

export default function Credits() {
    const styles = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    const { api } = useAuth();
    const billing = useBilling();
    useFocusEffect(useCallback(() => { void billing.refreshSales(); }, [billing.refreshSales]));
    const purchase = useStorePurchase();
    const [localBusyId, setBusyId] = useState<string | null>(null);
    const [localOutcome, setOutcome] = useState<PurchaseOutcome | null>(null);
    const activePackage = Object.values(billing.offerings?.all ?? {}).flatMap(offering => offering.availablePackages)
        .find(pkg => pkg?.product?.identifier === purchase.operation.productId);
    const busyId = localBusyId ?? (purchase.busy ? activePackage?.identifier ?? purchase.operation.kind : null);
    const outcome = localOutcome ?? purchase.operation.outcome;
    useEffect(() => { setOutcome(null); }, [purchase.operation.opId]);
    const startedOp = useRef<number | null>(null);
    useFocusEffect(useCallback(() => () => {
        if (startedOp.current !== null) purchase.abortPreparing(startedOp.current);
    }, [purchase.abortPreparing]));
    const [chosenId, setChosenId] = useState<string | null>(null);
    const [chosenPlanId, setChosenPlanId] = useState<string | null>(null);
    const [cadenceChoice, setCadence] = useState<Interval | null>(null);
    const [checkingCharged, setCheckingCharged] = useState(false);
    const balance = useBalanceDetails();
    const [owner, setOwner] = useState(getCacheUser());
    const [subscription, setSubscription] = useState<CreditSubscription | null>(null);
    const [subscriptionFailed, setSubscriptionFailed] = useState(false);
    const [storeIds, setStoreIds] = useState<string[]>([]);
    const [missingIds, setMissingIds] = useState<string[]>([]);
    const [cancelMessage, setCancelMessage] = useState<string | null>(null);
    const [retryCancellation, setRetryCancellation] = useState(false);
    const [costs, setCosts] = useState<ReturnType<typeof typicalCosts> | null>(null);
    const subscriptionRevision = useRef(0);
    useEffect(() => subscribeCacheUser(() => {
        subscriptionRevision.current++; setOwner(getCacheUser()); setSubscription(null); setSubscriptionFailed(false);
        setStoreIds([]); setMissingIds([]); setCancelMessage(null); setRetryCancellation(false);
    }), []);
    const refreshSubscription = useCallback(async () => {
        const user = getCacheUser(), version = ++subscriptionRevision.current;
        try {
            const row = await readSubscription(api);
            if (user === getCacheUser() && version === subscriptionRevision.current) { setSubscription(row); setSubscriptionFailed(false); }
            return row;
        } catch (error) {
            if (user === getCacheUser() && version === subscriptionRevision.current) setSubscriptionFailed(true);
            throw error;
        }
    }, [api]);
    // The server's answer and the store's own record, both read fresh: either can still hold a plan that has ended.
    async function refreshPlanAccess() {
        const [access, record] = await Promise.allSettled([billing.refreshGenerationAccess(), billing.refetchStoreRecord()]);
        return access.status === 'fulfilled' && record.status === 'fulfilled' && record.value;
    }
    const planEnded = useRef<() => void>(() => undefined);
    useFocusEffect(useCallback(() => {
        void refreshSubscription().then(row => { if (row?.status === 'ended') planEnded.current(); }).catch(() => {});
    }, [refreshSubscription, owner]));
    useOnPlanConfirmed(billing.generationConfirmed, () => { void Promise.allSettled([refreshSubscription(), balance.refresh()]); });
    useEffect(() => { let live = true; void fetchCatalog().then(models => { if (live) setCosts(typicalCosts(models)); }).catch(() => {}); return () => { live = false; }; }, []);
    async function refreshBalance(user: string | undefined) {
        const next = await api.getBalance();
        if (user && user === getCacheUser()) { publishBalance(user, next.balance); await balance.refresh(); }
    }
    async function cancel(mode: CancelMode) {
        if (!subscription || busyId) return;
        const release = purchase.acquireAuxiliary();
        if (!release) return;
        const user = getCacheUser(), id = subscription.id;
        setBusyId('cancel-subscription'); setCancelMessage(null); setRetryCancellation(false);
        try {
            const result = await cancelSubscription(api, id, mode);
            if (user !== getCacheUser()) return;
            setCancelMessage(mode === 'period_end' ? 'creditsPage.stopSuccess' : result.pending ? 'creditsPage.refundPending' : result.refunded ? 'creditsPage.refundConfirmed' : 'creditsPage.refundUnknown');
        } catch (error) {
            if (user !== getCacheUser()) return;
            if (error instanceof ApiError && error.status === 404 && error.code === 'no_live_subscription') setStoreIds(ids => [...ids, id]);
            else {
                if (error instanceof ApiError && error.code === 'subscription_not_found') setMissingIds(ids => [...ids, id]);
                setCancelMessage(subscriptionErrorKey(error)); setRetryCancellation(creditsRemoved(error));
            }
        } finally {
            if (user === getCacheUser()) await Promise.allSettled([
                refreshSubscription(), billing.refreshGenerationAccess(), refreshBalance(user),
            ]);
            release();
            setBusyId(null);
        }
    }

    const packPackages = useMemo(() => (billing.offerings?.all.credits?.availablePackages ?? []).filter(pkg => pkg?.product), [billing.offerings]);
    const planPackages = useMemo(() => generationPackages(billing.offerings), [billing.offerings]);
    const { catalog: packCatalog, status: packCatalogStatus, retry: retryPackCatalog } = usePackCatalog(api);
    const { catalog, status: catalogStatus, retry: retryCatalog } = usePlanCatalog(api);
    // Packs require an immediate full charge. Plans require verified store terms and the server grant.
    const paidPackPackages = useMemo(() => packPackages.filter(pkg => paidOnlyTerms(pkg.product) === 'ok'
        && packPackages.filter(other => other.product.identifier === pkg.product.identifier).length === 1), [packPackages]);
    const packs = useMemo(() => webParityPacks(toDisplayPackages(paidPackPackages, packCatalog)), [paidPackPackages, packCatalog]);
    // A store charge is still being checked: its card reads "On its way". A RevenueCat-only charge cannot be checked from the
    // app, so its card says it cannot be bought now. Both offer no buy control; a product with a store charge reads as on its way.
    const onItsWayIds = useMemo(() => new Set(billing.chargedPacks.filter(pack => pack.transactionKind === 'store').map(pack => pack.productId)), [billing.chargedPacks]);
    const unconfirmedIds = useMemo(() => new Set(billing.chargedPacks.filter(pack => pack.transactionKind !== 'store').map(pack => pack.productId)), [billing.chargedPacks]);
    const plans = useMemo(() => resolvePaidPlans(planPackages, catalog).plans, [planPackages, catalog]);
    const cadence = cadenceChoice ?? defaultCadence(plans);
    // The card and the button always agree: the chosen tier in this cadence, else Starter, else the cadence's first plan.
    // While plans exist the button never falls back to its grey, unnamed label.
    const chosenPlan = plans.find(plan => plan.id === chosenPlanId && plan.interval === cadence)
        ?? plans.find(plan => plan.generationPlan === 'starter' && plan.interval === cadence)
        ?? plans.find(plan => plan.interval === cadence)
        ?? null;
    // The plan button names the chosen plan, price and period, the same words the gate's button uses.
    const trialThen = trialThenLine(chosenPlan);
    const planButtonLabel = chosenPlan?.trialDays === 3 ? t('credits.hardPaywall.buyTrial', { days: '3' }) : chosenPlan
        ? t(CADENCE_COPY[chosenPlan.interval].cta, { plan: planName(chosenPlan.generationPlan), price: chosenPlan.priceString })
        : t('credits.subscriptions.continue');
    const catalogCredits = new Map(catalog.map((plan) => [plan.id, plan.credits]));
    // The store as a whole is unavailable only when it offers nothing at all. While the server catalogs load or fail, each
    // section shows its own loading state or notice with a Retry, so nothing flickers to "unavailable" on open.
    const storeEmpty = billing.status === 'ready' && planPackages.length === 0 && paidPackPackages.length === 0;
    const storeUnavailable = billing.status === 'off' || billing.status === 'unavailable' || storeEmpty;
    const storeBusy = billing.status === 'loading' || storeUnavailable;
    const canRetryStore = billing.status === 'unavailable' || storeEmpty;

    async function runPurchase(request: Parameters<typeof purchase.start>[0]) {
        if (busyId) return;
        setOutcome(null);
        const started = purchase.start(request);
        if (typeof started === 'string') return;
        startedOp.current = started.opId;
        await started.completion;
        if (getPurchaseSnapshot().opId === started.opId && getPurchaseSnapshot().phase === 'done') {
            await Promise.allSettled([refreshSubscription(), balance.refresh()]);
        }
    }
    async function buyPack(id: string) {
        const pkg = paidPackPackages.find(item => item.identifier === id);
        const expectedCredits = packs.find(item => item.id === id)?.credits;
        // Re-checked at the handoff: the offer bought is the one shown, still a full-price charge.
        const accepted = pkg && expectedCredits ? acceptOffer(pkg, 'pack', expectedCredits) : null;
        if (!pkg || !expectedCredits || !accepted || busyId) return;
        setChosenId(id);
        await runPurchase({ kind: 'pack', pkg, expectedCredits, accepted });
    }
    async function buyPlan() {
        const pkg = packageForPlan(planPackages, chosenPlan);
        if (!pkg || !chosenPlan) return;
        // The card shown is the offer accepted: same product, price, store option and server grant.
        const accepted = acceptOffer(pkg, 'generation', chosenPlan.grant);
        if (!accepted || accepted.fingerprint !== chosenPlan.fingerprint) return;
        await runPurchase({ kind: 'plan', pkg, accepted });
    }
    async function restore() { await runPurchase({ kind: 'restore' }); }

    function retryStore() {
        setOutcome(null);
        retryPackCatalog(); retryCatalog(); billing.retryOfferings();
        void billing.refreshSales();
    }

    // Asks the server about each charged pack now; a pack leaves the notice only once its credits are confirmed.
    async function checkCharged() {
        if (checkingCharged) return;
        setCheckingCharged(true);
        try { await billing.checkChargedPacks(); }
        finally { setCheckingCharged(false); }
    }

    async function retryGenerationAccess() {
        if (busyId) return;
        const release = purchase.acquireAuxiliary();
        if (!release) return;
        setBusyId('generation-access');
        setOutcome(null);
        try {
            await billing.refreshGenerationAccess();
        } catch {
            setOutcome({ kind: 'error' });
        } finally {
            void refreshSubscription().catch(() => {});
            release();
            setBusyId(null);
        }
    }

    // What happened to a pack is said right under the pack that was pressed; everything else is said below the lists.
    // While the pack list loads a pack's outcome waits for its place, so it is shown and announced once.
    const packOutcome = !localOutcome && purchase.operation.kind === 'pack';
    const outcomeWaits = packOutcome && (billing.status === 'loading' || (!storeBusy && packCatalogStatus === 'loading'));
    const outcomeCardId = packOutcome && !storeBusy ? packs.find(item => item.id === activePackage?.identifier)?.id : undefined;
    const outcomeView = outcomeWaits ? null : <>
        {outcome?.kind === 'credited' ? <ReceiptSlip title={t('credits.receipt.title')} footer={t('credits.receipt.thanks')} rows={[
            { label: t('credits.receipt.credits'), value: `+${outcome.credits}` },
            { label: t('credits.receipt.paid'), value: outcome.price },
            { label: t('credits.receipt.balance'), value: String(outcome.balance) },
        ]} /> : null}
        <PurchaseOutcomeState outcome={outcome} />
    </>;

    const managementURL = billing.managementURL;
    const openStorePage = purchase.actions.manage && managementURL
        ? () => void Linking.openURL(managementURL).catch(() => undefined) : undefined;
    const planShown = visibleSubscription(subscription) ? subscription : null;
    const planFromStore = planShown !== null && (planShown.billed_by === 'store' || storeIds.includes(planShown.id));
    const retryOnReturn = useRereadOnReturn({
        shown: planFingerprint(subscription),
        reread: async () => {
            const row = await refreshSubscription();
            return { shown: planFingerprint(row), fromStore: canChangeInStore(row) || storeIds.includes(row?.id ?? '') };
        },
        onChanged: async () => {
            const [credits, access] = await Promise.allSettled([refreshBalance(getCacheUser()), refreshPlanAccess()]);
            return credits.status === 'fulfilled' && access.status === 'fulfilled' && access.value;
        },
    });
    useEffect(() => {
        planEnded.current = () => { if (billing.generationActive) void refreshPlanAccess().then(done => { if (!done) retryOnReturn(); }); };
    });

    return (
        <ScrollView style={styles.screen} contentInsetAdjustmentBehavior="automatic" scrollIndicatorInsets={{ bottom: ds.space.lg }} contentContainerStyle={[styles.content, {
            paddingLeft: insets.left + ds.space.lg, paddingRight: insets.right + ds.space.lg, paddingBottom: insets.bottom + ds.space.huge,
        }]}>
            <Stack.Screen options={{ title: t(billing.canPurchase ? 'pricing.packs.buy' : 'menu.credits') }} />
            <Text variant="title1" tone="primary" style={styles.title} accessibilityRole="header">{t('credits.title')}</Text>
            <Text variant="callout" tone="secondary" style={styles.lead}>{t('credits.lead')}</Text>

            <BalanceCard details={balance.details} failed={balance.failed}>
                <CheckInEntry />
                <Link href="/history" asChild><Button variant="tertiary" label={t('credits.history')} /></Link>
            </BalanceCard>
            {/* Each charged pack gets the message its kind allows: only a store charge can be checked. */}
            {billing.chargedPacks.some(pack => pack.transactionKind === 'store') ? <ChargedPackNotice busy={checkingCharged} onCheck={() => void checkCharged()} /> : null}
            {billing.chargedPacks.some(pack => pack.transactionKind !== 'store') ? <UnconfirmedPackNotice /> : null}
            {!billing.canPurchase && billing.status !== 'loading' && !storeUnavailable ? <Text variant="body" tone="secondary" style={styles.notice}>{t('credits.notOpen')}</Text> : null}
            {billing.status === 'loading' ? <PurchaseState kind="loading" text={t('common.loading')} /> : storeUnavailable ? (
                <PurchaseState kind="unavailable" text={billing.status === 'off' ? t('billing.paywall.unavailableBuild')
                    : billing.generationActive ? t('credits.unavailable') : `${t('credits.subscriptions.unavailable')} ${t('credits.unavailable')}`}>
                    {canRetryStore ? <Button variant="secondary" label={t('credits.hardPaywall.retry')} disabled={busyId !== null} onPress={retryStore} /> : null}
                </PurchaseState>
            ) : null}

            {/* Billing off in this build: the notice above says so; empty plan and pack headings would only promise more. */}
            {billing.status === 'off' ? null : <>
            <View style={styles.section}>
                <Text variant="title2" tone="primary" accessibilityRole="header" style={styles.sectionTitle}>{t('credits.subscriptions.title')}</Text>
                <Text variant="body" tone="tertiary" style={styles.sectionBody}>{t('credits.subscriptions.body')}</Text>
                {planShown ? <CurrentPlanCard key={`${owner}:${planShown.id}`} subscription={planShown} storeBilled={planFromStore} missing={missingIds.includes(planShown.id)} retry={retryCancellation} message={cancelMessage} busy={busyId !== null} onCancel={cancel} onManage={openStorePage} /> : null}
                {!planShown && cancelMessage ? <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{t(cancelMessage)}</Text> : null}
                {subscriptionFailed && !subscription && billing.generationActive ? <Text variant="body" tone="accent" style={styles.ok}>{t('credits.subscriptions.active')}</Text> : null}
                {!billing.generationActive && !billing.generationAccessResolved && billing.status !== 'loading' ? (
                    <View style={styles.accessCheck}>
                        <Text variant="body" tone="tertiary" style={styles.muted}>{t('credits.subscriptions.accessUnavailable')}</Text>
                        <Button variant="secondary" accessibilityRole="button" disabled={busyId !== null} onPress={() => void retryGenerationAccess()} label={t('credits.subscriptions.retryAccess')} />
                    </View>
                ) : null}
                {billing.generationActive || storeBusy ? null : plans.length === 0 && catalogStatus !== 'ready' && planPackages.length > 0 ? (
                    // Paid plans need the server catalog's grant and valid terms; while it loads or fails, say so.
                    <View style={styles.list}><PlanCatalogNotice status={catalogStatus} onRetry={retryCatalog} /></View>
                ) : plans.length === 0 ? (
                    <PurchaseState kind="unavailable" text={t('credits.subscriptions.unavailable')} />
                ) : (
                    <View style={styles.list}>
                        <PlanCatalogNotice status={catalogStatus} onRetry={retryCatalog} />
                        <PlanCards plans={plans} packs={packs} credits={catalogCredits} cadence={cadence} chosenId={chosenPlan?.id}
                            onCadence={next => { setChosenPlanId(chooseOnCadence(plans, chosenPlan?.id ?? null, next)); setCadence(next); setOutcome(null); }}
                            onChoose={id => { setChosenPlanId(id); setOutcome(null); }} />
                    </View>
                )}
                {!billing.generationActive && chosenPlan?.interval ? <Text accessibilityLanguage="en" variant="caption" tone="tertiary" style={styles.terms}>{englishRun(renewalTerms(chosenPlan.interval, chosenPlan.priceString, store))}</Text> : null}
                {!billing.generationActive && !storeBusy && trialThen ? <Text variant="bodyStrong" tone="primary">{trialThen}</Text> : null}
                {!billing.generationActive && !storeBusy ? <Button variant="primary" accessibilityRole="button" disabled={!purchase.actions.buy || !billing.generationPurchaseReady || !chosenPlan || busyId !== null} onPress={() => void buyPlan()} textStyle={styles.centred} label={planButtonLabel} loading={busyId === chosenPlan?.id} /> : null}
            </View>

            <View style={styles.section}>
                <Text variant="title2" tone="primary" accessibilityRole="header" style={styles.sectionTitle}>{t('credits.packs.title')}</Text>
                {storeBusy ? null : packCatalogStatus === 'loading' ? <PurchaseState kind="loading" text={t('common.loading')} /> : packs.length === 0 ? (
                    <PurchaseState kind="unavailable" text={t('credits.unavailable')}><Button variant="secondary" label={t('credits.hardPaywall.retry')} onPress={retryPackCatalog} /></PurchaseState>
                ) : <View style={styles.packList}>{packs.map(item => <Fragment key={item.id}>
                    <PackCard pack={item} best={bestPackId(packs) === item.id} saving={packSavingPercent(item, packs)} costs={costs}
                        busy={busyId === item.id} chosen={chosenId === item.id} onItsWay={onItsWayIds.has(item.productId)} unconfirmed={unconfirmedIds.has(item.productId)}
                        disabled={!purchase.actions.buy || !billing.canPurchase || busyId !== null} onPress={() => void buyPack(item.id)}>
                        {chosenId === item.id ? <VeyCardPeek /> : null}
                    </PackCard>
                    {outcomeCardId === item.id ? outcomeView : null}
                </Fragment>)}</View>}
                <PackTaxNote />
            </View>
            </>}

            {outcomeCardId ? null : outcomeView}

            {busyId === 'restore' ? <PurchaseState kind="restoring" text={t('projectDocument.restoring')} /> : null}
            <Button variant="tertiary" accessibilityRole="button" disabled={!purchase.actions.restore || busyId !== null || !billing.canRestore} onPress={() => void restore()} textStyle={styles.accentInk} label={t('credits.restore')} loading={busyId === 'restore'} />
            {/* The plan card above has this button already when the store bills that plan. */}
            {openStorePage && !(planFromStore && billing.status !== 'off') && [billing.generationSource, billing.publishSource].some(source => source === 'store' || source === 'both') ? (
                <Button variant="tertiary" accessibilityRole="link" onPress={openStorePage} textStyle={styles.accentInk} label={t('credits.manage')} />
            ) : null}
            <View style={styles.legal}>
                {LEGAL_LINKS.slice(0, 2).map((item) => (
                    <Button variant="tertiary" key={item.route} accessibilityRole="link" onPress={() => void router.push(item.route)} label={t(item.labelKey)} size="sm" hitSlop={6}>
                        <Text variant="footnote" tone="secondary" style={styles.legalText}>{t(item.labelKey)}</Text>
                    </Button>
                ))}
            </View>
        </ScrollView>
    );
}

const sheets = themedStyles((p) => ({
    accentInk: { color: p.accent },
    // A plan label that wraps at the largest text size stays centred in English too (the shared button centres only other locales).
    centred: { textAlign: 'center' },

    screen: { flex: 1, backgroundColor: p.bg },
    content: { width: '100%', maxWidth: 960, alignSelf: 'center', padding: ds.space.lg, paddingBottom: ds.space.huge, gap: ds.space.lg },
    title: { color: p.textPrimary, },
    lead: { color: p.textSecondary, },
    notice: { color: p.textSecondary, backgroundColor: p.bgElevated1, borderColor: p.borderSubtle, borderWidth: 1, borderRadius: ds.radius.md, padding: ds.space.md },
    section: { gap: ds.space.sm, borderTopColor: p.borderSubtle, borderTopWidth: 1, paddingTop: ds.space.lg },
    sectionTitle: { color: p.textPrimary, },
    sectionBody: { color: p.textTertiary, },
    accessCheck: { gap: ds.space.sm },
    list: { gap: ds.space.sm },
    packList: { gap: ds.space.md },
    terms: { color: p.textTertiary, },
    balance: { fontVariant: ['tabular-nums'] },
    legalText: { textDecorationLine: 'underline' },
    legal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: ds.space.xl, marginTop: ds.space.xs },
    muted: { color: p.textTertiary },
    ok: { color: p.accent },
    error: { color: p.danger },
}));
