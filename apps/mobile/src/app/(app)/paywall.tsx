import { useDockInset } from '../../lib/bottomBar';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import RevenueCatUI from 'react-native-purchases-ui';
import type { CustomerInfo, PurchasesError, PurchasesPackage, PurchasesStoreTransaction } from 'react-native-purchases';
import { useBilling, type BillingSource } from '../../billing/BillingProvider';
import { useStorePurchase } from '../../billing/useStorePurchase';
import {
    getNativeSnapshot, releaseNative, reserveNative, settleExternalUnmount, subscribePurchase, transactionMatches,
    type ExternalPurchaseOperation, type NativeLease, type PurchaseRequest,
} from '../../billing/storePurchaseStore';
import { acceptOffer, matchesAccepted } from '../../billing/acceptedOffer';
import { storeChargedNothing, storeReportedFailure } from '../../billing/storeErrors';
import { checkPaywallPurchase, parsePaywallOffering, paywallsEnabled } from '../../billing/paywallGate';
import { PURCHASED_HOLD_MS, isPlanPick, paywallVey } from '../../billing/paywallVey';
import { VeyCharacter } from '../../components/VeyCharacter';
import { touchTarget } from '../../lib/a11y';
import { playSuccess } from '../../lib/haptics';
import { Button, Text, themedStyles, useThemedStyles } from '../../components/ui';
import { formatLocale, t } from '../../lib/i18n';
import { ds } from '../../theme';
import { creditsFor, generationPlanFor, hasRetiredGenerationPackages, type GenerationCatalogPlan, type PackCatalogRow } from '../../lib/billing';
import { subscriptionDays, paidOnlyTerms, paidPublishPackages, resolvePaidPlans, restoreVerdict, type EntitlementKey } from '../../billing/paidOffer';
import { usePlanCatalog } from '../../lib/usePlanCatalog';
import { useAuth } from '../../auth/AuthProvider';
import { usePackCatalog } from '../../lib/usePackCatalog';
import { PurchaseState } from '../../components/credits/PurchaseState';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { captureEvent } from '../../lib/analytics/events';

const PURCHASE_CANCELLED_ERROR = '1';
const PAYMENT_PENDING_ERROR = '20';

// The RevenueCat dashboard paywall for one offering (ADR-0108 amendment 4). Off unless the build sets
// EXPO_PUBLIC_RC_PAYWALLS_ENABLED; the Credits and Publish screens stay the fallback.
export default function Paywall() {
    const router = useRouter();
    const themed = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets(), dockInset = useDockInset(insets.bottom);
    const { fontScale } = useWindowDimensions();
    const billing = useBilling();
    const { api } = useAuth();
    const { catalog: packCatalog, status: packCatalogStatus, retry: retryPackCatalog } = usePackCatalog(api);
    // The server's plan list: a Generation plan is sold here only with its verified grant (trial_days 0 or 3).
    const { catalog: planCatalog, status: planCatalogStatus, retry: retryPlanCatalog } = usePlanCatalog(api);
    const { startExternal, actions } = useStorePurchase();
    const offeringId = parsePaywallOffering(useLocalSearchParams<{ offering?: string }>().offering);
    const offering = offeringId ? billing.offerings?.all[offeringId] ?? null : null;
    const [vey, react] = useReducer(paywallVey, null, () => paywallVey(null, { type: 'open', offering: offeringId ?? 'generation' }));
    const active = useRef<ExternalPurchaseOperation | null>(null);
    const restoreActive = useRef<ExternalPurchaseOperation | null>(null);
    const untrackedRestore = useRef(false);
    const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    // RevenueCat's sheet can start a Restore without asking first, so the sheet itself holds the one store reservation
    // for as long as it is on screen. When anything else holds it, the sheet is withheld and the person waits.
    const sheet = useSheetLease(paywallsEnabled() && offeringId !== null);
    const required: EntitlementKey | undefined = offeringId === 'generation' || offeringId === 'publish' ? offeringId : undefined;
    useEffect(() => { if (offeringId) captureEvent('paywall_viewed', { mode: 'screen' }); }, [offeringId]);
    // A cold deep link has no history: fall back to the credits screen so there is always a way out.
    const close = useCallback(() => { if (router.canGoBack()) router.back(); else router.replace('/credits'); }, [router]);
    useEffect(() => () => {
        clearTimeout(closing.current);
        const operation = active.current;
        if (operation) settleExternalUnmount(operation);
    }, []);

    const onInitiated = useCallback(({ packageBeingPurchased, resume }: { packageBeingPurchased: PurchasesPackage; resume: (go: boolean) => void }) => {
        if (!actions.buy || !sheet.lease) { react({ type: 'refused', result: 'busy' }); resume(false); return; }
        const request = requestFor(packageBeingPurchased, packCatalog, planCatalog, offeringId, offering?.availablePackages ?? []);
        if (!request) { react({ type: 'refused', result: 'not_ready' }); resume(false); return; }
        const operation = startExternal(request, sheet.lease);
        if (typeof operation === 'string') {
            react({ type: 'refused', result: operation === 'busy' ? 'busy' : 'not_ready' });
            resume(false);
            return;
        }
        active.current = operation;
        react({ type: 'checking' });
        void Promise.all([operation.ready, checkPaywallPurchase(packageBeingPurchased, {
            canPurchase: billing.canPurchase,
            generationActive: billing.generationActive,
            refreshSales: billing.refreshSales,
            refreshGenerationAccess: () => billing.refreshGenerationAccess(),
            publishActive: billing.publishActive,
            refreshPublishAccess: () => billing.refreshPublishAccess(),
        })]).then(async ([prepared, result]) => {
            if (active.current !== operation) { resume(false); return; }
            if (!prepared) { react({ type: 'failed' }); resume(false); return; }
            if (result !== 'ok') {
                if (result === 'sales_closed') operation.finish({ kind: 'sales_closed' });
                else if (result === 'generation_already_active') operation.abort();
                else operation.finish({ kind: 'error' });
                react({ type: 'refused', result });
                resume(false);
                return;
            }
            // The final offer check and the durable pending record, before RevenueCat may open the store sheet.
            if (!(await operation.markStore())) {
                if (active.current === operation) react({ type: 'refused', result: 'not_ready' });
                resume(false);
                return;
            }
            react({ type: 'store' });
            resume(true);
        }).catch(() => {
            operation.finish({ kind: 'error' });
            react({ type: 'failed' });
            resume(false);
        });
    }, [actions.buy, billing, startExternal, packCatalog, planCatalog, offeringId, offering, sheet.lease]);

    const scheduleClose = useCallback(() => {
        if (!closing.current) closing.current = setTimeout(close, PURCHASED_HOLD_MS);
    }, [close]);
    const onCompleted = useCallback(({ customerInfo, storeTransaction }: { customerInfo: CustomerInfo; storeTransaction: PurchasesStoreTransaction }) => void (async () => {
        const operation = active.current;
        // Nothing is written until the live operation matches this callback (product, proof, lease, session) once. A
        // pack's proof counts only after its transaction tie is saved.
        const claim = operation && operation.kind !== 'restore' ? await operation.claim({
            productId: storeTransaction?.productIdentifier, transactionId: storeTransaction?.transactionIdentifier, info: customerInfo,
        }) : 'ignored';
        if (claim === 'ignored' || claim === 'unproven' || !operation) {
            // A duplicate, stale or other-product callback leaves the live operation alone; this product without proof
            // ends as pending. Either way the bound account's own record is read again, independently.
            const outcome = claim === 'unproven' ? operation?.finish({ kind: 'pending' }) : null;
            if (outcome?.kind === 'pending') { react({ type: 'pending' }); scheduleClose(); }
            void billing.refreshStoreRecord();
            void billing.refreshAccess();
            return;
        }
        if (!billing.applyCustomerInfo(customerInfo, claim)) {
            const outcome = operation.finish({ kind: 'pending' });
            if (outcome?.kind === 'pending') { react({ type: 'pending' }); scheduleClose(); }
            void billing.refreshStoreRecord();
            void billing.refreshAccess();
            return;
        }
        void operation.complete(claim).then(outcome => {
            if (!outcome || active.current !== operation) return;
            if (outcome.kind === 'credited' || outcome.kind === 'subscribed') {
                if (offeringId) react({ type: 'purchased', offering: offeringId });
                void playSuccess();
            } else if (outcome.kind === 'pending') react({ type: 'pending' });
            scheduleClose();
        });
    })(), [billing, offeringId, scheduleClose]);

    const onCancelled = useCallback(() => {
        const outcome = active.current?.finish({ kind: 'cancelled' });
        if (outcome?.kind === 'cancelled') react({ type: 'cancelled' });
    }, []);
    const onError = useCallback(({ error }: { error: PurchasesError }) => {
        // Only an error the store says charged nothing settles the attempt; any other failure stays pending.
        const outcome = active.current?.finish({ kind: error.code === PAYMENT_PENDING_ERROR ? 'pending'
            : error.code === PURCHASE_CANCELLED_ERROR ? 'cancelled' : 'error' }, storeChargedNothing(error), storeReportedFailure(error));
        if (outcome?.kind === 'pending') react({ type: 'pending' });
        else if (outcome?.kind === 'cancelled') react({ type: 'cancelled' });
        else if (outcome?.kind === 'error') react({ type: 'failed' });
    }, []);
    const onRestoreStarted = useCallback(() => {
        const operation = sheet.lease ? startExternal({ kind: 'restore' }, sheet.lease) : 'busy';
        if (typeof operation === 'string') {
            restoreActive.current = null; untrackedRestore.current = true;
            react({ type: 'refused', result: operation === 'busy' ? 'busy' : 'not_ready' }); return;
        }
        untrackedRestore.current = false;
        restoreActive.current = operation;
        active.current = operation;
        void operation.ready.then(prepared => {
            if (!prepared || active.current !== operation) return;
            void operation.markStore().then(marked => { if (marked && active.current === operation) react({ type: 'store' }); });
        });
    }, [startExternal, sheet.lease]);
    const onRestoreCompleted = useCallback(({ customerInfo }: { customerInfo: CustomerInfo }) => void (async () => {
        const operation = restoreActive.current;
        void billing.refreshAccess();
        if (!operation || untrackedRestore.current || !operation.live()) {
            // An untracked or stale restore writes nothing. The bound account's access is refreshed on its own, and the
            // refusal shown when it started stays the answer: never success or "nothing found".
            untrackedRestore.current = false;
            return;
        }
        // Accepted only once, for the live restore that started it, for the same account and session. Pending attempts
        // are settled only by the account's own fresh record, attempt by attempt, never cleared wholesale.
        const claim = await operation.claim({ info: customerInfo });
        if (claim === 'ignored' || claim === 'unproven') { void billing.refreshStoreRecord(); return; }
        const applied = billing.applyCustomerInfo(customerInfo, claim);
        void billing.refreshStoreRecord();
        void operation.complete(claim, applied ? restoreVerdict(customerInfo, required) : 'unverified').then(outcome => {
            if (!outcome || active.current !== operation) return;
            if (outcome.kind === 'restored' || outcome.kind === 'nothingToRestore') react({ type: 'restored', restored: outcome.kind === 'restored' });
            else if (outcome.kind === 'pending') react({ type: 'pending' });
            if (outcome.kind === 'restored') void playSuccess();
        });
    })(), [billing, required]);
    const onRestoreError = useCallback(() => {
        const outcome = restoreActive.current?.finish({ kind: 'error' });
        if (outcome?.kind === 'error' || untrackedRestore.current) react({ type: 'failed' });
        untrackedRestore.current = false;
    }, []);

    const retry = useCallback(() => { retryPackCatalog(); retryPlanCatalog(); billing.retryOfferings(); void billing.refreshSales(); },
        [billing, retryPackCatalog, retryPlanCatalog]);
    const retryAccess = useCallback(() => {
        billing.retryOfferings();
        void Promise.allSettled([billing.refreshSales(), billing.refreshAccess()]);
    }, [billing]);
    if (!paywallsEnabled()) return <Unavailable kind="unavailable" text={t('billing.paywall.unavailableBuild')} onClose={close} />;
    if (!offeringId) return <Redirect href="/credits" />;
    if (billing.status === 'loading') return <Unavailable kind="loading" text={t('common.loading')} onClose={close} />;
    const accessResolved = offeringId === 'credits' || (offeringId === 'generation' ? billing.generationAccessResolved : billing.publishAccessResolved);
    if (!accessResolved && billing.status === 'ready') return <Unavailable kind="unavailable"
        text={t(offeringId === 'generation' ? 'credits.subscriptions.accessUnavailable' : 'billing.paywall.notReady')} onRetry={retryAccess} onClose={close} />;
    const alreadyActive = offeringId === 'generation' ? billing.generationActive : offeringId === 'publish' ? billing.publishActive : false;
    if (alreadyActive && offeringId !== 'credits') {
        const source = offeringId === 'generation' ? billing.generationSource : billing.publishSource;
        const periodEnd = offeringId === 'generation' ? billing.generationPeriodEnd : billing.publishPeriodEnd;
        return <ActiveSubscription offering={offeringId} source={source} periodEnd={periodEnd} managementURL={billing.managementURL} canManage={actions.manage} onClose={close}
            onManageWeb={() => router.replace(offeringId === 'generation' ? '/credits' : '/publish/workflows')} />;
    }
    if (offeringId === 'credits' && packCatalogStatus !== 'ready') return <Unavailable
        kind={packCatalogStatus === 'loading' ? 'loading' : 'unavailable'}
        text={t(packCatalogStatus === 'loading' ? 'common.loading' : 'credits.unavailable')}
        onRetry={packCatalogStatus === 'error' ? retry : undefined} onClose={close} />;
    if (!offering || !billing.canPurchase) return <Unavailable kind="unavailable" text={t(billing.salesOpen ? 'billing.paywall.notReady' : 'billing.paywall.salesClosed')} onRetry={retry} onClose={close} />;
    // The custom Credits screen filters retired packages even when the dashboard offering is stale.
    if (hasRetiredGenerationPackages(offering.availablePackages)) return <Redirect href="/credits" />;
    // Native dashboard copy is remote. Route trial offers to our own store-aware disclosures.
    if (offeringId === 'publish' && offering.availablePackages.some(pkg => subscriptionDays(pkg.product) !== null
        && paidOnlyTerms(pkg.product) !== 'ok')) return <Redirect href="/publish" />;
    if (offeringId === 'generation' && offering.availablePackages.some(pkg => generationPlanFor(pkg?.product?.identifier ?? '') !== null
        && paidOnlyTerms(pkg.product) !== 'ok')) return <Redirect href="/credits" />;
    // The dashboard template cannot be told the server's grant or trial, so it is shown only when the server's plan list
    // has a supported trial policy and grants every listed plan; otherwise the app's own Credits screen sells instead.
    if (offeringId === 'generation' && planCatalogStatus !== 'ready') return <Unavailable
        kind={planCatalogStatus === 'loading' ? 'loading' : 'unavailable'}
        text={t(planCatalogStatus === 'loading' ? 'common.loading' : 'credits.subscriptions.unavailable')}
        onRetry={planCatalogStatus === 'error' ? retry : undefined} onClose={close} />;
    if (offeringId === 'generation' && !generationOfferingVerified(offering.availablePackages, planCatalog)) return <Redirect href="/credits" />;
    // The same rule for Publish and packs: an offering with anything but an immediate full charge is not shown.
    if (offeringId !== 'generation' && offering.availablePackages.some(pkg => paidOnlyTerms(pkg?.product) !== 'ok')) return <Unavailable
        kind="unavailable" text={t('billing.paywall.notReady')} onRetry={retry} onClose={close} />;
    // The sheet may open only while this screen holds the one store lock; anything else waits and can retry.
    if (!sheet.lease) return <Unavailable kind="unavailable" text={t('paywallOffer.busy')} onRetry={sheet.retry} onClose={close} />;
    return (
        <View style={[styles.screen, themed.page, { paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: dockInset }]}>
            <Stack.Screen options={{ title: t('billing.paywall.title'), headerShown: false }} />
            <View style={[themed.header, { paddingTop: insets.top + ds.space.sm }]}>
                <VeyCharacter width={fontScale >= 1.3 ? 56 : 84} mood={vey.mood} interactive onReact={() => react({ type: 'poke' })} />
                <View style={themed.bubble}>
                    <Text variant="body" tone="primary" accessibilityLiveRegion="polite">{t(vey.line)}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} accessibilityState={{ disabled: !actions.close }} disabled={!actions.close}
                    hitSlop={8} style={[touchTarget, styles.close]} onPress={close}>
                    <Text variant="title3" tone="secondary">×</Text>
                </Pressable>
            </View>
            <RevenueCatUI.Paywall
                style={styles.screen}
                options={{ offering }}
                onInteraction={event => { if (isPlanPick(event.component_type)) react({ type: 'pick' }); }}
                onPurchasePackageInitiated={onInitiated}
                onPurchaseCompleted={onCompleted}
                onPurchaseCancelled={onCancelled}
                onPurchaseError={onError}
                onRestoreStarted={onRestoreStarted}
                onRestoreCompleted={onRestoreCompleted}
                onRestoreError={onRestoreError}
                // The paywall may dismiss itself after a purchase; the celebration timer closes instead.
                onDismiss={() => {
                    if (!closing.current && actions.close) close();
                }}
            />
        </View>
    );
}

// Every listed Generation package must resolve to a paid plan with the server's grant, and none may be withheld.
function generationOfferingVerified(listed: readonly PurchasesPackage[], catalog: readonly GenerationCatalogPlan[]): boolean {
    const { plans, withheld } = resolvePaidPlans(listed, catalog);
    return withheld === 0 && plans.length > 0;
}

// Each dashboard offering sells one family only, and only packages it actually lists. Every request carries the offer
// accepted here, which the provider checks again against a fresh catalog right before the store sheet. A Generation
// plan needs the server's own verified grant. Anything else is refused before the shared lock or StoreKit.
function requestFor(pkg: PurchasesPackage, catalog: readonly PackCatalogRow[], planCatalog: readonly GenerationCatalogPlan[],
    offeringId: string | null, listed: readonly PurchasesPackage[]): PurchaseRequest | null {
    const productId = pkg?.product?.identifier;
    // The package as this screen listed and displayed it. Every family accepts the displayed offer, never the incoming
    // package, and the incoming package must still match it exactly (CWE-367).
    const shown = typeof productId === 'string' ? listed.find(item => item.identifier === pkg.identifier && item.product?.identifier === productId) : undefined;
    if (typeof productId !== 'string' || !shown) return null;
    // One listing per product, and the shared paid-only rule at the final handoff for every family.
    if (listed.filter(item => item.product?.identifier === productId).length !== 1 || paidOnlyTerms(pkg.product) !== 'ok') return null;
    if (offeringId === 'credits') {
        const credits = creditsFor(productId, catalog);
        const accepted = credits !== null ? acceptOffer(shown, 'pack', credits) : null;
        return accepted && credits !== null && matchesAccepted(pkg, accepted) ? { kind: 'pack', pkg, expectedCredits: credits, accepted } : null;
    }
    if (offeringId === 'generation') {
        const plan = resolvePaidPlans(listed, planCatalog).plans.find(item => item.id === pkg.identifier && item.productId === productId);
        const accepted = plan ? acceptOffer(pkg, 'generation', plan.grant) : null;
        return accepted && accepted.fingerprint === plan?.fingerprint ? { kind: 'plan', pkg, accepted } : null;
    }
    if (offeringId === 'publish') {
        const accepted = paidPublishPackages(listed).some(item => item === shown) ? acceptOffer(shown, 'publish', null) : null;
        return accepted && matchesAccepted(pkg, accepted) ? { kind: 'plan', pkg, accepted } : null;
    }
    return null;
}

// Holds the native store reservation for as long as the sheet is mounted; re-tries when the reservation frees up.
function useSheetLease(wanted: boolean): { lease: NativeLease | null; retry(): void } {
    const held = useSyncExternalStore(subscribePurchase, getNativeSnapshot, getNativeSnapshot);
    const [attempt, retry] = useReducer((count: number) => count + 1, 0);
    const mine = useRef<NativeLease | null>(null);
    useEffect(() => {
        if (!wanted || mine.current) return;
        if (held === null) mine.current = reserveNative('sheet');
    }, [wanted, held, attempt]);
    useEffect(() => () => { releaseNative(mine.current); mine.current = null; }, []);
    // eslint-disable-next-line react-hooks/refs -- the ref is compared with the store snapshot that re-renders this hook.
    return { lease: held !== null && held === mine.current ? held : null, retry };
}

function ActiveSubscription({ offering, source, periodEnd, managementURL, canManage, onManageWeb, onClose }: {
    offering: 'generation' | 'publish'; source: BillingSource; periodEnd: string | null; managementURL: string | null;
    canManage: boolean; onManageWeb(): void; onClose(): void;
}) {
    const themed = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    const storeActive = source === 'store' || source === 'both';
    const webActive = source === 'web' || source === 'both';
    const period = periodEnd ? t('creditsPage.periodEnd', {
        date: new Date(periodEnd).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }),
    }) : null;
    return <ScrollView style={[styles.screen, themed.page]} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.center, {
        paddingLeft: insets.left + ds.space.xxl, paddingRight: insets.right + ds.space.xxl, paddingBottom: insets.bottom + ds.space.xxl,
    }]}>
        <Stack.Screen options={{ title: t('billing.paywall.title') }} />
        <View style={themed.activeCard} accessibilityRole="summary">
            <Text variant="title2" tone="primary" accessibilityRole="header">{t(offering === 'generation' ? 'credits.subscriptions.active' : 'publishHome.fullPublishing')}</Text>
            {period ? <Text variant="body" tone="secondary">{period}</Text> : null}
            <View style={styles.actions}>
                {storeActive && managementURL ? <Button variant="primary" accessibilityRole="link" label={t('billing.paywall.manageStore')}
                    disabled={!canManage} onPress={() => { void WebBrowser.openBrowserAsync(managementURL); }} /> : null}
                {webActive ? <Button variant={storeActive ? 'secondary' : 'primary'} label={t('billing.paywall.manageWeb')} disabled={!canManage} onPress={onManageWeb} /> : null}
                <Button variant="secondary" label={t('common.close')} onPress={onClose} />
            </View>
        </View>
    </ScrollView>;
}

// A dead end is never acceptable: the person can always retry the store load or leave.
function Unavailable({ kind, text, onRetry, onClose }: { kind: 'loading' | 'unavailable'; text: string; onRetry?: () => void; onClose(): void }) {
    const themed = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    return (
        <ScrollView style={[styles.screen, themed.page]} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.center, {
            paddingLeft: insets.left + ds.space.xxl, paddingRight: insets.right + ds.space.xxl, paddingBottom: insets.bottom + ds.space.xxl,
        }]}>
            <Stack.Screen options={{ title: t('billing.paywall.title') }} />
            <PurchaseState kind={kind} text={text}>
                <View style={styles.actions}>
                    {onRetry ? <Button variant="primary" label={t('recovery.retry')} onPress={onRetry} /> : null}
                    <Button variant="secondary" label={t('common.close')} onPress={onClose} />
                </View>
            </PurchaseState>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    close: { alignSelf: 'flex-start', alignItems: 'center' },
    actions: { gap: ds.space.md, alignSelf: 'stretch' },
    center: { flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', padding: ds.space.xxl },
});
const sheets = themedStyles(p => ({
    page: { backgroundColor: p.bg },
    header: { width: '100%', maxWidth: 900, alignSelf: 'center', flexDirection: 'row', alignItems: 'flex-start', gap: ds.space.md, paddingHorizontal: ds.space.gutter, paddingBottom: ds.space.sm },
    bubble: { flex: 1, padding: ds.space.md, borderRadius: ds.radius.xl, borderBottomStartRadius: ds.space.xs, backgroundColor: p.bgElevated1 },
    activeCard: { alignSelf: 'stretch', gap: ds.space.lg, padding: ds.space.xl, borderRadius: ds.radius.xl, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
}));
