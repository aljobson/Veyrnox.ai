import { offerDismissed, offerNavigated } from '../lib/offerDismissal';
import { takeOfferOrigin } from '../lib/offerFocus';
import { GoalImageExample } from './GoalImageExample';
import { creationExamples } from '../lib/creditOffers';
import { GoalPreviewStage } from './GoalPreviewStage';
import { listenForOffer, setOfferAccess } from '../lib/paywallPrompt';
import { usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useBilling } from '../billing/BillingProvider';
import { useStorePurchase } from '../billing/useStorePurchase';
import { confirmSignOut } from '../lib/confirmSignOut';
import { renewalTerms } from '../lib/billing';
import { acceptOffer } from '../billing/acceptedOffer';
import { chooseOnCadence, initialSelection, offerFingerprint, paidOnlyTerms, planFingerprint, resolvePaidPlans, type PaidPlan, type PlanCadence } from '../billing/paidOffer';
import { usePlanCatalog } from '../lib/usePlanCatalog';
import { hardPaywallEnabled, hardPaywallState, hasSpendableBalance, isHardPaywallExempt, onLockedAttempt, onNavigation, setHardPaywallLocked } from '../lib/hardPaywall';
import { t } from '../lib/i18n';
import { firstRunPaywallNote } from '../lib/hardPaywallFirstRun';
import { readFirstGoal } from '../lib/firstGoalStore';
import { copyKindForGoal, PAYWALL_TITLE_KEYS, type CopyKind } from '../lib/goalCopy';
import { firstRunEnabled, signupKeptModel } from '../lib/signupDraft';
import { useExampleCatalog } from '../lib/useExampleCatalog';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { observe } from '../lib/network';
import { subscribeBalance, subscribeSpend } from '../lib/balanceEvents';
import { Text } from './ui';
import { OfferButton } from './paywall/OfferButton';
import { OfferLinks, OfferSummary, offerSummaryInline } from './paywall/OfferSummary';
import { offerStatus } from './paywall/offerStatus';
import { OFFER } from './paywall/offerPalette';
import { PaidPlanCards } from './paywall/PaidPlanCards';
import { SixPillarGuide } from './paywall/SixPillarGuide';
import { modalSafePadding } from '../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { captureEvent } from '../lib/analytics/events';

const ENABLED = hardPaywallEnabled();
// ADR-0108 amendment 2: with the flag on, a signed-in person with no paid plan lands in the app and is shown this paywall,
// which they can close. The API guard waits for confirmed credits or paid access. Trying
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
    useLayoutEffect(() => { read.current++; spent.current = false; setBalance(undefined); }, [generation]);
    useEffect(() => subscribeCacheUser(() => { setHardPaywallLocked(ENABLED); read.current++; spent.current = false; setBalance(undefined); setAccount(getCacheUser()); }), []);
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
    useEffect(() => {
        setOfferAccess(billing.paidAccess);
        return () => setOfferAccess(false);
    }, [billing.paidAccess]);
    const [dismissed, setDismissed] = useState(true);
    const [requested, setRequested] = useState<CopyKind | null | undefined>(undefined);
    const [musicPlan, setMusicPlan] = useState(false);
    const { generation } = useAuth();
    useEffect(() => {
        setDismissed(true);
        setMusicPlan(false); setRequested(null);
        if (!ENABLED) return;
        return listenForOffer('plan', kind => {
            setRequested(kind === 'song' ? 'audio' : copyKindForGoal(kind === 'studio' ? null : kind));
            setMusicPlan(kind === 'song');
            setDismissed(false);
        });
    }, [generation]);
    const { balance, retry } = useGateBalance(pathname, ENABLED);
    const state = hardPaywallState({ enabled: ENABLED, paidAccess: billing.paidAccess, accessResolved: billing.accessResolved, billingStatus: billing.status, balance });
    useLayoutEffect(() => {
        setHardPaywallLocked(state !== 'open');
        return () => setHardPaywallLocked(ENABLED);
    }, [state, generation, billing.paidAccess, balance]);
    useEffect(() => onLockedAttempt(() => { setRequested(null); setMusicPlan(false); setDismissed(false); }), []);
    useEffect(() => {
        if (state === 'open' && (!musicPlan || billing.paidAccess)) setDismissed(true);
    }, [state, musicPlan, billing.paidAccess]);
    const prompted = useRef<string | null>(null);
    useEffect(() => {
        const owner = getCacheUser();
        if (!ENABLED || !owner || state !== 'locked' || !pathname || !firstRunEnabled()) return;
        const model = signupKeptModel(owner);
        if (!model || prompted.current === owner) return;
        if (model === 'ace-step-1.5' ? pathname !== '/music/create' : pathname !== '/create/' + model) return;
        prompted.current = owner;
        setRequested(undefined);
        setMusicPlan(false);
        setDismissed(false);
    }, [generation, pathname, state]);
    const show = ((musicPlan && !billing.paidAccess) || state === 'locked' || state === 'unknown') && !dismissed && !isHardPaywallExempt(pathname);
    useEffect(() => { if (show) captureEvent('paywall_viewed', { mode: 'hard' }); }, [show]);
    const origin = useRef<(() => void) | undefined>(undefined);
    // Only a verified entitlement opening the gate can replace the invoking
    // control as the focus destination. Credits alone also open the gate.
    const [confirmed, setConfirmed] = useState(false);
    const wasVisible = useRef(false);
    const success = useRef(false);
    const restore = useCallback(() => {
        if (success.current) setConfirmed(true);
        else origin.current?.();
        origin.current = undefined;
        success.current = false;
    }, []);
    useLayoutEffect(() => {
        if (show) origin.current = takeOfferOrigin();
        if (!show && wasVisible.current) {
            success.current = billing.paidAccess && !dismissed;
            if (Platform.OS !== 'ios') restore();
        }
        wasVisible.current = show;
    }, [show, billing.paidAccess, dismissed, restore]);
    useLayoutEffect(() => {
        setConfirmed(false);
        success.current = false;
    }, [generation, pathname]);
    useLayoutEffect(() => {
        if (show || !billing.paidAccess) setConfirmed(false);
    }, [show, billing.paidAccess]);
    const navigating = useRef(false);
    function leaveForLink() {
        navigating.current = true;
        origin.current = undefined;
        setDismissed(true);
        offerNavigated();
    }
    const [presented, setPresented] = useState(false);
    useLayoutEffect(() => { if (!show) setPresented(false); }, [show]);
    return <>
        {confirmed && billing.paidAccess && !show ? <PlanConfirmation /> : null}
        {children}
        <Modal visible={show} onDismiss={() => {
            if (navigating.current) return;
            restore();
            offerDismissed();
        }} onShow={() => { navigating.current = false; setPresented(true); }} animationType="slide" onRequestClose={() => setDismissed(true)}>
            {show ? <LockedScreen onNavigate={leaveForLink} presented={presented} requested={requested} checking={false} unknown={state === 'unknown'} onRetry={retry} onClose={() => setDismissed(true)} /> : null}
        </Modal>
    </>;
}

function PlanConfirmation() {
    const insets = useOptionalSafeAreaInsets();
    const target = useRef<React.ComponentRef<typeof View>>(null);
    const focused = useRef(false);
    return <View testID="plan-active-confirmation" accessible accessibilityLabel={t('paywallOffer.active')}
        ref={target} onLayout={() => {
            if (target.current && !focused.current) {
                focused.current = true;
                AccessibilityInfo.sendAccessibilityEvent(target.current, 'focus');
            }
        }} style={{ paddingTop: insets.top + 8, paddingBottom: 8, alignItems: 'center' }}>
        <Text variant="callout">{t('paywallOffer.active')}</Text>
    </View>;
}

function LockedScreen({ onNavigate, presented, requested, checking, unknown, onRetry, onClose }: { onNavigate: () => void; presented: boolean; requested: CopyKind | null | undefined; checking: boolean; unknown: boolean; onRetry: () => void; onClose: () => void }) {
    const insets = useOptionalSafeAreaInsets();
    const { api, signOut } = useAuth();
    const router = useRouter();
    const billing = useBilling();
    const purchase = useStorePurchase();
    const dimensions = useWindowDimensions();
    const { catalog, status: catalogStatus, retry: retryCatalog } = usePlanCatalog(api, !unknown);
    const accountId = getCacheUser();
    const keptModelId = firstRunEnabled() && accountId ? signupKeptModel(accountId) : null;
    const live = useExampleCatalog(!unknown);
    const publish = Object.values(billing.offerings?.all ?? {}).flatMap(o => o.availablePackages)
        .find(pkg => pkg?.product?.identifier === 'ai.veyrnox.publish.monthly')?.product.priceString;
    const note = firstRunPaywallNote({ enabled: firstRunEnabled(), keptModelId, models: live });
    // The answer to "what do you want to make?" names what the plan unlocks; any other answer keeps the general title.
    const [goalKind, setGoalKind] = useState<CopyKind | null>(null);
    useEffect(() => {
        if (requested !== undefined || unknown) return;
        let live = true;
        readFirstGoal().then(goal => { if (live) setGoalKind(copyKindForGoal(goal)); }).catch(() => undefined);
        return () => { live = false; };
    }, [requested, unknown]);
    useEffect(() => { if (!unknown) void billing.refreshSales(); }, [billing.refreshSales, unknown]);
    const packages = useMemo(() => (billing.offerings?.all.generation?.availablePackages ?? []).filter(pkg => pkg?.product), [billing.offerings]);
    // Paid-only: a plan with any introductory offer (free or paid, well-formed or not) or without a single server grant
    // is withheld, so no calendar trial is ever misstated and no card shows credits the server did not confirm.
    const { plans: rawPlans } = useMemo(() => resolvePaidPlans(packages, catalog), [packages, catalog]);
    // Zero-trial posture (0659), kept literal so the web/mobile gate test can see it: no card with trial days survives.
    const plans = useMemo(() => rawPlans.filter(plan => (plan.trialDays ?? 0) <= 0), [rawPlans]);
    const offer = useOfferSelection(plans);
    const { chosen, changed } = offer;
    const ready = billing.status === 'ready' && catalogStatus === 'ready';
    const noPlans = !checking && ready && plans.length === 0;
    const showPlans = !unknown && plans.length > 0;
    const canBuy = billing.status === 'ready' && billing.canPurchase && billing.generationPurchaseReady && !!chosen && !changed && !purchase.busy;
    const notice = !showPlans ? null : !billing.canPurchase ? t('credits.notOpen') : changed ? t('paywallOffer.offerChanged') : !chosen ? t('paywallOffer.choose') : null;
    const statusKey = billing.status === 'unavailable' ? 'paywallOffer.storeUnavailable' : offerStatus(purchase.operation);
    function buy() {
        const pkg = packages.find(item => item.identifier === chosen?.id);
        // Final handoff: the package must still be exactly the offer the person reviewed, and still a full-price charge.
        if (!canBuy || !pkg || !chosen || paidOnlyTerms(pkg.product) !== 'ok') return;
        if (offerFingerprint(pkg.product, chosen.grant) !== offer.fingerprint) return;
        // The reviewed offer travels with the purchase and is checked again against a fresh catalog at the handoff.
        const accepted = acceptOffer(pkg, 'generation', chosen.grant);
        if (!accepted || accepted.fingerprint !== offer.fingerprint) return;
        purchase.start({ kind: 'plan', pkg, accepted });
    }
    function retryPlans() { void billing.refreshSales(); void billing.refreshGenerationAccess(); retryCatalog(); }
    const safe = modalSafePadding(insets, OFFER.inset);
    const inline = offerSummaryInline(dimensions);
    const [guide, setGuide] = useState(false);
    // Only the one-time signup offer falls back to the onboarding answer.
    const kind = unknown ? null : requested === undefined ? goalKind : requested;
    const title = useRef<React.ComponentRef<typeof View>>(null);
    useEffect(() => {
        if (presented && title.current) AccessibilityInfo.sendAccessibilityEvent(title.current, 'focus');
    }, [presented]);
    const summary = <OfferSummary inline={inline} chosen={showPlans ? chosen : null} showCta={showPlans}
        terms={showPlans && chosen ? renewalTerms(chosen.interval, chosen.priceString, Platform.OS === 'ios' ? 'ios' : 'android') : null}
        notice={notice} status={statusKey ? t(statusKey) : null} canBuy={canBuy}
        bottomInset={safe.paddingBottom} onBuy={buy}>
        {!unknown ? <OfferLinks canRestore={!purchase.busy && billing.canRestore} onRestore={() => purchase.start({ kind: 'restore' })} onLink={route => { onNavigate(); router.push(route); }} /> : null}
    </OfferSummary>;
    return <View style={styles.screen} testID="hard-paywall" experimental_accessibilityOrder={inline ? ['offer-body', 'offer-dismiss'] : ['offer-body', 'offer-footer', 'offer-dismiss']} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        {/* Fixed above the scroll area: its opaque band covers the clock area, and "Not now" stays reachable while the page scrolls. */}
        <View nativeID="offer-dismiss" testID="hard-paywall-top" style={[styles.topBar, { paddingTop: Math.max(20, insets.top) + 4, paddingLeft: safe.paddingLeft, paddingRight: safe.paddingRight }]}>
            <OfferButton variant="link" label={t('credits.paywall.later')} onPress={onClose} />
        </View>
        <ScrollView nativeID="offer-body" style={styles.scroll} contentContainerStyle={[styles.content, { paddingLeft: safe.paddingLeft, paddingRight: safe.paddingRight, paddingTop: 8, gap: dimensions.height < 740 ? 8 : 12 }]}>
            <View style={styles.header}>
                <View accessible ref={title} accessibilityRole="header"><Text maxFontSizeMultiplier={0} variant="title2" accessibilityRole="header" style={styles.fg}>{t(kind ? PAYWALL_TITLE_KEYS[kind] : 'credits.hardPaywall.title')}</Text></View>
                <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{t('credits.hardPaywall.paidBody')}</Text>
                {!unknown && note.kind !== 'none' ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary} testID="hard-paywall-first-run-note">
                    {note.kind === 'savedPrice'
                        ? t('credits.hardPaywall.firstRun.savedPrice', { model: note.model, credits: note.credits })
                        : t('credits.hardPaywall.firstRun.saved')}
                </Text> : null}
            </View>
            {kind === 'video' ? <GoalPreviewStage presented={presented} models={live} /> : kind === 'image' ? <GoalImageExample models={live} /> : null}
            {checking || (!unknown && billing.status === 'loading') ? <View style={styles.row}><ActivityIndicator color={OFFER.amber} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /><Text maxFontSizeMultiplier={0} style={styles.secondary}>{t('paywallOffer.checking')}</Text></View> : null}
            {unknown ? <View style={styles.block}>
                <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{t('paywallOffer.accessFailed')}</Text>
                <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{t('credits.hardPaywall.unavailable')}</Text>
                <OfferButton label={t('credits.hardPaywall.retry')} onPress={onRetry} />
            </View> : <>
                {catalogStatus === 'loading' ? <View style={styles.row}>
                    <ActivityIndicator color={OFFER.amber} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary} accessibilityLiveRegion="polite">{t('credits.planDetails.loading')}</Text>
                </View> : catalogStatus === 'error' ? <View style={styles.block}>
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary} accessibilityRole="alert" accessibilityLiveRegion="polite">{t('credits.planDetails.failed')}</Text>
                    <OfferButton label={t('credits.planDetails.retry')} onPress={retryCatalog} />
                </View> : null}
                {noPlans ? <View style={styles.block}>
                    <Text maxFontSizeMultiplier={0} style={styles.fg}>{t('paywallOffer.loadFailed')}</Text>
                    <OfferButton label={t('paywallOffer.retry')} onPress={retryPlans} />
                </View> : null}
                {showPlans && changed && chosen ? <OfferButton label={[t('paywallOffer.review'), t(chosen.interval === 'month' ? 'paywallOffer.perMonth' : 'paywallOffer.perYear', { price: chosen.priceString })].join(' · ')} onPress={() => offer.choose(chosen.id)} disabled={purchase.busy} /> : null}
                {showPlans ? <PaidPlanCards examples={creationExamples(live)} publish={publish} plans={plans} cadence={offer.cadence} chosenId={chosen?.id ?? null} disabled={purchase.busy}
                    onCadence={offer.setCadence} onChoose={offer.choose} /> : null}
                <OfferButton testID="toggle-tool-guide" expanded={guide} variant="link" label={t(guide ? 'paywallOffer.less' : 'paywallOffer.guide.title')} onPress={() => setGuide(!guide)} />
                {guide ? <>
                <View style={styles.block}>
                    <Text maxFontSizeMultiplier={0} variant="title2" accessibilityRole="header" style={styles.fg}>{t('paywallOffer.title')}</Text>
                    <Text maxFontSizeMultiplier={0} style={styles.secondary}>{t('paywallOffer.body')}</Text>
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.publishSeparate')}</Text>
                </View>
                <SixPillarGuide />
                </> : null}
            </>}
            <View style={styles.account}>
                <OfferButton variant="link" label={t('public.account.signOut')} onPress={() => confirmSignOut(signOut)} />
                <OfferButton variant="link" label={t('credits.hardPaywall.deleteAccount')} onPress={() => router.push('/delete-account')} />
            </View>
            {inline ? summary : null}
        </ScrollView>
        {inline ? null : summary}
    </View>;
}

// Monthly first and Starter when offered. The exact offer a choice was made at (product, price, currency, price text and
// grant) is kept, so any change asks for a fresh review instead of charging something the person never saw. A period
// change keeps the tier or clears the choice.
function useOfferSelection(plans: readonly PaidPlan[]) {
    const [pick, setPick] = useState<{ cadence: PlanCadence; chosenId: string | null; fingerprint: string | null } | null>(null);
    const initial = initialSelection(plans);
    const fingerprintOf = (id: string | null) => { const plan = plans.find(p => p.id === id); return plan ? planFingerprint(plan) : null; };
    // Freeze the default choice and its offer the first time plans appear (state adjusted during render, no effect).
    if (pick === null && plans.length > 0) setPick({ ...initial, fingerprint: fingerprintOf(initial.chosenId) });
    const current = pick ?? { ...initial, fingerprint: fingerprintOf(initial.chosenId) };
    const cadence = plans.some(p => p.interval === current.cadence) ? current.cadence : initial.cadence;
    const chosen = cadence === current.cadence ? plans.find(p => p.id === current.chosenId && p.interval === cadence) ?? null : null;
    return {
        cadence, chosen, fingerprint: current.fingerprint, changed: !!chosen && planFingerprint(chosen) !== current.fingerprint,
        choose: (id: string) => setPick({ cadence, chosenId: id, fingerprint: fingerprintOf(id) }),
        setCadence: (next: PlanCadence) => {
            const id = chooseOnCadence(plans, chosen?.id ?? null, next);
            setPick({ cadence: next, chosenId: id, fingerprint: fingerprintOf(id) });
        },
    };
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: OFFER.canvas },
    scroll: { flex: 1 },
    content: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: OFFER.inset, paddingBottom: 24, gap: 20 },
    topBar: { alignItems: 'flex-end', backgroundColor: OFFER.canvas, paddingBottom: 4 },
    header: { gap: 8 },
    rule: { width: 40, height: 3, borderRadius: 2, backgroundColor: OFFER.amber },
    block: { gap: 8 },
    row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    account: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
    fg: { color: OFFER.fg },
    secondary: { color: OFFER.secondary },
});
