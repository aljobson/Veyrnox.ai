import { usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Purchases from 'react-native-purchases';
import { ActivityIndicator, AppState, Modal, Platform, ScrollView, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useBilling } from '../billing/BillingProvider';
import { useStorePurchase } from '../billing/useStorePurchase';
import { LEGAL_LINKS } from '../lib/account';
import { confirmSignOut } from '../lib/confirmSignOut';
import { gateTrialByEligibility, renewalTerms, toDisplayPackages } from '../lib/billing';
import { usePlanCatalog } from '../lib/usePlanCatalog';
import { HARD_PAYWALL_STARTER_CREDITS, HARD_PAYWALL_STEP_COUNT, hardPaywallEnabled, hardPaywallState, hasIntroSteps, hasSpendableBalance, introTrialDays, isHardPaywallExempt, onLockedAttempt, onNavigation, setHardPaywallLocked } from '../lib/hardPaywall';
import { t } from '../lib/i18n';
import { firstRunEnabled, signupKeptModel } from '../lib/signupDraft';
import { firstRunPaywallNote } from '../lib/hardPaywallFirstRun';
import { fetchCatalogCached, type CatalogModel } from '../lib/media';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { observe } from '../lib/network';
import { subscribeBalance, subscribeSpend } from '../lib/balanceEvents';
import { Button, Text, themedStyles, useThemedStyles } from './ui';
import { PlanCards, initialCadence, type Cadence } from './credits/PlanCards';
import { PlanCatalogNotice } from './credits/PlanCatalogNotice';
import { VeyCharacter } from './VeyCharacter';
import { modalSafePadding } from '../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { captureEvent } from '../lib/analytics/events';

const ENABLED = hardPaywallEnabled();
// RevenueCat INTRO_ELIGIBILITY_STATUS_ELIGIBLE; the enum is not imported so a mocked SDK cannot break the screen.
const INTRO_ELIGIBLE = 2;

// ADR-0108 amendment 2: with the flag on, a signed-in person with no paid plan lands in the app and is shown this paywall,
// which they can close. Nothing that costs credits runs until they subscribe (guardPaidAction in the API client); trying
// one brings the paywall back.
// "Let them spend": an account holding credits is not locked. The balance comes from the account read, is judged when the
// gate opens, on a screen change, on Retry and on an account change, and never when a spend moves it, so the paywall does
// not open over a result. A failed read is 'unknown' (retry), never a lock.
function useGateBalance(pathname: string | null, enabled: boolean) {
    const { api, status, generation } = useAuth();
    const [balance, setBalance] = useState<number | null | undefined>(undefined);
    const [account, setAccount] = useState(getCacheUser());
    const read = useRef(0);
    const spent = useRef(false);
    const refresh = useCallback(() => {
        const seq = ++read.current;
        const user = getCacheUser();
        observe(api.getBalance()).then(next => next.balance, () => null).then(value => {
            if (seq === read.current && user === getCacheUser()) setBalance(typeof value === 'number' && Number.isFinite(value) ? value : null);
        });
    }, [api]);
    // A sign-in, sign-out or account switch bumps the session generation: drop the old answer and read again.
    useEffect(() => { read.current++; spent.current = false; setBalance(undefined); }, [generation]);
    useEffect(() => subscribeCacheUser(() => { read.current++; spent.current = false; setBalance(undefined); setAccount(getCacheUser()); }), []);
    // A spend marks that the next screen change is the result flow and drops any read that began before it; it never
    // re-judges the balance by itself. Credit that arrives (a pack, a restore, credits added elsewhere) is not a spend: the
    // balance is read again, because a cached zero would otherwise keep the paywall up.
    const known = useRef<number | null | undefined>(undefined);
    known.current = balance;
    const spend = useCallback(() => { if (known.current !== undefined) read.current++; spent.current = true; }, []);
    useEffect(() => subscribeSpend(spend), [spend]);
    useEffect(() => subscribeBalance((_user, next) => {
        const before = known.current;
        if (hasSpendableBalance(before)) { if (next <= (before as number)) spend(); return; }
        if (next > 0) refresh();
    }), [refresh, spend]);
    // Coming back to the app re-reads while the paywall is up, so credit added elsewhere clears it.
    useEffect(() => {
        const sub = AppState.addEventListener('change', next => { if (next === 'active' && enabled && !hasSpendableBalance(known.current)) refresh(); });
        return () => sub.remove();
    }, [enabled, refresh]);
    const seen = useRef(pathname);
    useEffect(() => {
        if (!enabled || status !== 'signedIn') return;
        if (seen.current !== pathname) {
            seen.current = pathname;
            const step = onNavigation(spent.current);
            spent.current = step.spentSinceRead;
            if (!step.judge) return;
        }
        refresh();
    }, [enabled, status, pathname, account, generation, refresh]);
    return { balance: enabled ? balance : undefined, retry: () => { setBalance(undefined); refresh(); } };
}

export function HardPaywallGate({ children }: { children: ReactNode }) {
    const billing = useBilling();
    const pathname = usePathname();
    const [dismissed, setDismissed] = useState(false);
    const { balance, retry } = useGateBalance(pathname, ENABLED);
    const state = hardPaywallState({ enabled: ENABLED, paidAccess: billing.paidAccess, accessResolved: billing.accessResolved, billingStatus: billing.status, balance });
    useEffect(() => { setHardPaywallLocked(state === 'locked' || state === 'unknown'); return () => setHardPaywallLocked(false); }, [state]);
    useEffect(() => onLockedAttempt(() => setDismissed(false)), []);
    const show = (state === 'locked' || state === 'unknown') && !dismissed && !isHardPaywallExempt(pathname);
    useEffect(() => { if (show) captureEvent('paywall_viewed', { mode: 'hard' }); }, [show]);
    return <>
        {children}
        {show ? <Modal animationType="slide" onRequestClose={() => setDismissed(true)}><LockedScreen checking={false} unknown={state === 'unknown'} onRetry={retry} onClose={() => setDismissed(true)} /></Modal> : null}
    </>;
}

function LockedScreen({ checking, unknown, onRetry, onClose }: { checking: boolean; unknown: boolean; onRetry: () => void; onClose: () => void }) {
    const s = useThemedStyles(styles);
    const insets = useOptionalSafeAreaInsets();
    const { api, signOut } = useAuth();
    const router = useRouter();
    const billing = useBilling();
    const purchase = useStorePurchase();
    const [cadenceChoice, setCadence] = useState<Cadence | null>(null);
    const [chosenId, setChosenId] = useState<string | null>(null);
    const { catalog, status: catalogStatus, retry: retryCatalog } = usePlanCatalog(api);
    const accountId = getCacheUser();
    const keptModelId = firstRunEnabled() && accountId ? signupKeptModel(accountId) : null;
    const [models, setModels] = useState<CatalogModel[] | null>(null);
    useEffect(() => {
        if (!keptModelId) return;
        let live = true;
        // Only a catalog the network has just confirmed may quote a price; a saved copy never does.
        fetchCatalogCached().then(result => { if (live) setModels(result.meta.fromCache || result.meta.stale ? null : result.value); }).catch(() => { if (live) setModels(null); });
        return () => { live = false; };
    }, [keptModelId]);
    const note = firstRunPaywallNote({ enabled: firstRunEnabled(), keptModelId, models });
    const [step, setStep] = useState(1);
    useEffect(() => { void billing.refreshSales(); }, [billing.refreshSales]);
    const packages = useMemo(() => (billing.offerings?.all.generation?.availablePackages ?? []).filter(pkg => pkg?.product), [billing.offerings]);
    const rawPlans = useMemo(() => toDisplayPackages(packages).filter(plan => plan.generationPlan !== null && plan.interval !== null), [packages]);
    const store = Platform.OS === 'ios' ? 'ios' : 'android';
    // iOS: the store says per Apple ID whether the introductory offer can still be used; until it says eligible, no trial is shown.
    const [eligible, setEligible] = useState<ReadonlySet<string> | null>(null);
    useEffect(() => {
        const ids = rawPlans.filter(plan => (plan.trialDays ?? 0) > 0).map(plan => plan.productId);
        if (store !== 'ios' || ids.length === 0 || typeof Purchases?.checkTrialOrIntroductoryPriceEligibility !== 'function') return;
        let live = true;
        Purchases.checkTrialOrIntroductoryPriceEligibility(ids).then(result => {
            if (live) setEligible(new Set(ids.filter(id => result[id]?.status === INTRO_ELIGIBLE)));
        }).catch(() => { if (live) setEligible(new Set()); });
        return () => { live = false; };
    }, [rawPlans, store]);
    const plans = useMemo(() => gateTrialByEligibility(rawPlans, store, eligible), [rawPlans, store, eligible]);
    const cadence = cadenceChoice ?? initialCadence(plans);
    const chosen = plans.find(plan => plan.id === chosenId && plan.interval === cadence)
        ?? plans.find(plan => plan.generationPlan === 'starter' && plan.interval === cadence)
        ?? plans.find(plan => plan.interval === cadence) ?? null;
    const noPlans = !checking && plans.length === 0;
    const trialDays = introTrialDays(plans, chosen);
    const intro = hasIntroSteps(trialDays, step);
    const stepValues = { days: trialDays, count: HARD_PAYWALL_STARTER_CREDITS, store: store === 'ios' ? 'App Store' : 'Google Play' };
    const canBuy = billing.canPurchase && billing.generationPurchaseReady && !!chosen && !purchase.busy;
    const message = purchase.operation.outcome?.kind === 'error' ? t('credits.error')
        : purchase.operation.outcome?.kind === 'cancelled' ? t('credits.cancelled')
        : purchase.operation.outcome?.kind === 'pending' ? t('credits.pending') : null;
    function buy() {
        const pkg = packages.find(item => item.identifier === chosen?.id);
        if (canBuy && pkg) purchase.start({ kind: 'plan', pkg });
    }
    const inTrial = trialDays > 0;
    const safe = modalSafePadding(insets, 24);
    return <ScrollView style={s.screen} contentContainerStyle={[s.content, safe, { paddingTop: Math.max(64, insets.top + 24) }]}
        testID="hard-paywall" accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <Button variant="tertiary" label={t('credits.paywall.later')} onPress={onClose} />
        <View style={s.vey}><VeyCharacter width={120} interactive mood="wave" /></View>
        {inTrial ? <>
            <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{t('credits.hardPaywall.step', { current: step, total: HARD_PAYWALL_STEP_COUNT })}</Text>
            <Text variant="title1" accessibilityRole="header">{step === 1 ? t('credits.hardPaywall.step1.title', stepValues) : step === 2 ? t('credits.hardPaywall.step2.title', stepValues) : t('credits.hardPaywall.step3.title', stepValues)}</Text>
            <Text tone="secondary">{step === 1 ? t('credits.hardPaywall.step1.body', stepValues) : step === 2 ? t('credits.hardPaywall.step2.body', stepValues) : t('credits.hardPaywall.step3.body', stepValues)}</Text>
            {step === 1 ? <>
                <Text>{'✓  '}{t('credits.hardPaywall.step1.p1', stepValues)}</Text>
                <Text>{'✓  '}{t('credits.hardPaywall.step1.p2', stepValues)}</Text>
                <Text>{'✓  '}{t('credits.hardPaywall.step1.p3', stepValues)}</Text>
            </> : null}
            {step === 2 ? <>
                <Text>{'✓  '}{t('credits.hardPaywall.step2.p1', stepValues)}</Text>
                <Text>{'✓  '}{t('credits.hardPaywall.step2.p2', stepValues)}</Text>
            </> : null}
            {intro ? <>
                <Button label={t('credits.hardPaywall.continue')} onPress={() => setStep(n => n + 1)} />
                {step > 1 ? <Button variant="tertiary" label={t('credits.hardPaywall.back')} onPress={() => setStep(n => n - 1)} /> : null}
            </> : <Button variant="tertiary" label={t('credits.hardPaywall.back')} onPress={() => setStep(n => n - 1)} />}
        </> : <>
            <Text variant="title1" accessibilityRole="header">{t('credits.hardPaywall.title')}</Text>
            <Text tone="secondary">{t('credits.hardPaywall.bodyFree', { count: HARD_PAYWALL_STARTER_CREDITS })}</Text>
        </>}
        {!unknown && !intro && note.kind !== 'none' ? <Text tone="secondary" testID="hard-paywall-first-run-note">{note.kind === 'savedPrice' ? t('credits.hardPaywall.firstRun.savedPrice', { model: note.model, credits: note.credits }) : t('credits.hardPaywall.firstRun.saved')}</Text> : null}
        {checking ? <View style={s.row}><ActivityIndicator /><Text tone="secondary">{t('credits.hardPaywall.checking')}</Text></View> : null}
        {unknown ? <>
            <Text tone="secondary">{t('credits.hardPaywall.unavailable')}</Text>
            <Button variant="secondary" label={t('credits.hardPaywall.retry')} onPress={onRetry} />
        </> : null}
        {noPlans && !unknown ? <>
            <Text tone="secondary">{t('credits.hardPaywall.unavailable')}</Text>
            <Button variant="secondary" label={t('credits.hardPaywall.retry')} onPress={() => { void billing.refreshSales(); void billing.refreshGenerationAccess(); }} />
        </> : null}
        {plans.length > 0 && !intro && !unknown ? <>
            <PlanCatalogNotice status={catalogStatus} onRetry={retryCatalog} />
            <PlanCards plans={plans} packs={[]} credits={new Map(catalog.map(plan => [plan.id, plan.credits]))}
                cadence={cadence} chosenId={chosen?.id} disabled={purchase.busy}
                onCadence={next => { setCadence(next); setChosenId(null); }} onChoose={setChosenId} />
            {chosen?.interval && (chosen.trialDays ?? 0) > 0 ? <Text variant="footnote">{t('credits.hardPaywall.trialTerms', { days: chosen.trialDays ?? 0, price: chosen.priceString, interval: t(chosen.interval === 'year' ? 'credits.paywall.year' : 'credits.paywall.month') })}</Text> : null}
            {chosen?.interval ? <Text variant="caption" tone="tertiary" accessibilityLanguage="en">{renewalTerms(chosen.interval, chosen.priceString, Platform.OS === 'ios' ? 'ios' : 'android')}</Text> : null}
            {!billing.canPurchase ? <Text variant="footnote" tone="secondary">{t('credits.notOpen')}</Text> : null}
            <Button label={chosen ? ((chosen.trialDays ?? 0) > 0 ? t('credits.hardPaywall.buyTrial', { days: chosen.trialDays ?? 0 }) : t('credits.paywall.buyPlan', { plan: chosen.generationPlan ?? '', price: chosen.priceString, period: t(chosen.interval === 'year' ? 'credits.paywall.year' : 'credits.paywall.month') })) : ''}
                disabled={!canBuy} onPress={buy} />
        </> : null}
        {message ? <Text tone="secondary">{message}</Text> : null}
        <View style={s.links}>
            {LEGAL_LINKS.slice(0, 2).map(item => <Button key={item.route} variant="tertiary" accessibilityRole="link" label={t(item.labelKey)} onPress={() => router.push(item.route)} />)}
            <Button variant="tertiary" label={t('credits.restore')} disabled={purchase.busy || !billing.canRestore} onPress={() => purchase.start({ kind: 'restore' })} />
        </View>
        <Button variant="tertiary" label={t('public.account.signOut')} onPress={() => confirmSignOut(signOut)} />
        <Button variant="tertiary" label={t('credits.hardPaywall.deleteAccount')} onPress={() => router.push('/delete-account')} />
    </ScrollView>;
}
const styles = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    content: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 24, paddingTop: 64, gap: 12 },
    vey: { alignItems: 'center' }, row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
}));
