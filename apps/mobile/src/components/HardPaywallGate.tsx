import { GenerationAccessContext } from '../billing/GenerationAccessContext';
import { offerDismissed, offerNavigated } from '../lib/offerDismissal';
import { takeOfferOrigin } from '../lib/offerFocus';
import { GoalImageExample } from './GoalImageExample';
import { creationExamples } from '../lib/creditOffers';
import { GoalPreviewStage } from './GoalPreviewStage';
import { listenForOffer, setOfferAccess } from '../lib/paywallPrompt';
import { type Href, usePathname, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Modal, Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useBilling } from '../billing/BillingProvider';
import { useStorePurchase } from '../billing/useStorePurchase';
import { confirmSignOut } from '../lib/confirmSignOut';
import { generationPackages, renewalTerms } from '../lib/billing';
import { CADENCE_COPY } from '../lib/planCadence';
import { acceptOffer } from '../billing/acceptedOffer';
import { chooseOnCadence, initialSelection, offerFingerprint, subscriptionDays, planFingerprint, resolvePaidPlans, type PaidPlan, type PlanCadence, packageForPlan } from '../billing/paidOffer';
import { usePlanCatalog } from '../lib/usePlanCatalog';
import { WelcomeFlow } from '../lib/WelcomeFlow';
import { useFirstRunPending } from '../lib/firstRunPending';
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
import { Text, themedStyles, useThemedStyles } from './ui';
import { OfferButton } from './paywall/OfferButton';
import { OfferLinks, OfferNotes, OfferSummary, offerSummaryInline } from './paywall/OfferSummary';
import { offerStatusText } from './paywall/offerStatus';
import { OFFER, offerColors } from './paywall/offerPalette';
import { PaidPlanCards } from './paywall/PaidPlanCards';
import { PricePlaceholder } from './paywall/PlanPrice';
import { SixPillarGuide } from './paywall/SixPillarGuide';
import { modalSafePadding } from '../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { TOAST_ABOVE_TAB_BAR } from '../theme';
import { captureEvent } from '../lib/analytics/events';
import { useReducedMotionResolved } from './ui/useReducedMotion';
import { modalAnimationType } from './ui/modalMotion';

// Always guard paid submissions. Browsing and saved-model navigation never open an offer.
function useGateBalance(pathname: string | null) {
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
    useEffect(() => subscribeCacheUser(() => { setHardPaywallLocked(true); read.current++; spent.current = false; setBalance(undefined); setAccount(getCacheUser()); }), []);
    // A spend marks that the next screen change is the result flow and drops any read that began before it; it never
    // re-judges the balance by itself. Credit that arrives (a pack, a restore, credits added elsewhere) is not a spend: the
    // balance is read again, because a cached zero would otherwise keep the paywall up.
    const known = useRef<number | null | undefined>(undefined);
    known.current = balance;
    const spend = useCallback(() => { if (known.current !== undefined) read.current++; spent.current = true; }, []);
    useEffect(() => subscribeSpend(spend), [spend]);
    useEffect(() => subscribeBalance((user, next) => {
        if (getCacheUser() && user !== getCacheUser()) return;
        const before = known.current;
        if (hasSpendableBalance(before)) {
            if (next <= (before as number)) {
                spend();
                setBalance(next);
            }
            return;
        }
        if (next > 0) refresh();
    }), [refresh, spend]);
    // Coming back to the app re-reads while the paywall is up, so credit added elsewhere clears it.
    useEffect(() => {
        const sub = AppState.addEventListener('change', next => { if (next === 'active' && !hasSpendableBalance(known.current)) refresh(); });
        return () => sub.remove();
    }, [refresh]);
    const seen = useRef(pathname);
    useEffect(() => {
        if (status !== 'signedIn') return;
        if (seen.current !== pathname) {
            seen.current = pathname;
            const step = onNavigation(spent.current);
            spent.current = step.spentSinceRead;
            if (!step.judge) return;
        }
        refresh();
    }, [status, pathname, account, generation, refresh]);
    return { balance, retry: () => { setBalance(undefined); refresh(); } };
}

export function HardPaywallGate({ children }: { children: ReactNode }) {
    const reducedMotion = useReducedMotionResolved();
    const billing = useBilling();
    const generationAccess = billing.generationActive ?? billing.paidAccess;
    const pathname = usePathname();
    useEffect(() => {
        setOfferAccess(generationAccess);
        return () => setOfferAccess(false);
    }, [generationAccess]);
    const pending = useFirstRunPending();
    const enabled = hardPaywallEnabled();
    const [presentation, setPresentation] = useState<'initial' | 'welcome' | 'manual' | null>(enabled ? 'initial' : null);
    const dismissed = presentation === null;
    // The signed-in stack remounts on every session generation.
    const welcome = useMemo(() => {
        if (!enabled) return null;
        let tool: Href | undefined;
        return {
            deferTool(href: Href) { tool = href; },
            finishVibe() {
                const next = tool;
                tool = undefined;
                setPresentation('welcome');
                return next;
            },
        };
    }, [enabled]);
    const [requested, setRequested] = useState<CopyKind | null | undefined>(undefined);
    const [explicitPlan, setExplicitPlan] = useState(false);
    const { generation, status } = useAuth();
    useEffect(() => {
        setPresentation(enabled ? 'initial' : null);
        setExplicitPlan(false); setRequested(null);
        return listenForOffer('plan', kind => {
            setRequested(kind === 'song' ? 'audio' : copyKindForGoal(kind === 'studio' ? null : kind));
            setExplicitPlan(true);
            setPresentation('manual');
        });
    }, [generation, enabled]);
    const { balance, retry } = useGateBalance(pathname);
    const state = hardPaywallState({ enabled: true, paidAccess: generationAccess, accessResolved: billing.generationAccessResolved ?? billing.accessResolved, billingStatus: billing.status, balance });
    useLayoutEffect(() => {
        setHardPaywallLocked(state !== 'open');
        return () => setHardPaywallLocked(true);
    }, [state, generation, generationAccess, balance]);
    useEffect(() => onLockedAttempt(() => { setRequested(null); setExplicitPlan(false); setPresentation('manual'); }), []);
    // A welcome offer is independent of spending permission. Never turn a
    // positive balance into a lock, or a later spend into a launch offer.
    const automatic = presentation === 'initial' || presentation === 'welcome';
    const paid = billing.paidAccess || generationAccess || billing.publishActive;
    const resolved = billing.accessResolved && (billing.generationAccessResolved ?? true)
        && (billing.publishAccessResolved ?? true);
    useEffect(() => {
        if (state === 'open') {
            setPresentation(current => current === 'welcome' && !generationAccess ? current : null);
            setExplicitPlan(false);
        }
    }, [state, generationAccess]);
    useEffect(() => {
        if (automatic && paid) setPresentation(null);
    }, [automatic, paid]);
    const autoShow = status === 'signedIn' && !pending && resolved && !paid
        && (state === 'locked' || (presentation === 'welcome' && state === 'open'));
    const show = !dismissed && !isHardPaywallExempt(pathname) && (automatic
        ? autoShow
        : (explicitPlan && !generationAccess) || state !== 'open');
    useEffect(() => { if (show) captureEvent('paywall_viewed', { mode: 'hard' }); }, [show]);
    const origin = useRef<(() => void) | undefined>(undefined);
    // Only a verified entitlement opening the gate can replace the invoking
    // control as the focus destination. Credits alone also open the gate.
    const [confirmed, setConfirmed] = useState(false);
    const hideConfirmation = useCallback(() => setConfirmed(false), []);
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
            success.current = generationAccess && !dismissed;
            if (Platform.OS !== 'ios') restore();
        }
        wasVisible.current = show;
    }, [show, generationAccess, dismissed, restore]);
    useLayoutEffect(() => {
        setConfirmed(false);
        success.current = false;
    }, [generation, pathname]);
    useLayoutEffect(() => {
        if (show || !generationAccess) setConfirmed(false);
    }, [show, generationAccess]);
    const navigating = useRef(false);
    function leaveForLink() {
        navigating.current = true;
        origin.current = undefined;
        setPresentation(null);
        offerNavigated();
    }
    const [presented, setPresented] = useState(false);
    useLayoutEffect(() => { if (!show) setPresented(false); }, [show]);
    return <>
        <GenerationAccessContext.Provider value={billing}>
            <WelcomeFlow.Provider value={welcome}>{children}</WelcomeFlow.Provider>
        </GenerationAccessContext.Provider>
        {confirmed && generationAccess && !show ? <PlanConfirmation onDone={hideConfirmation} /> : null}
        <Modal visible={show} onDismiss={() => {
            if (navigating.current) return;
            restore();
            offerDismissed();
        }} onShow={() => { navigating.current = false; setPresented(true); }} animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={() => setPresentation(null)}>
            {show ? <LockedScreen onNavigate={leaveForLink} presented={presented} requested={requested} checking={state === 'checking'} unknown={state === 'unknown'} onRetry={retry} onClose={() => setPresentation(null)} /> : null}
        </Modal>
    </>;
}

export const PLAN_CONFIRMATION_MS = 5000;

// Floats over the page: in the page's own flow it pushed every screen down and stayed until the next navigation.
function PlanConfirmation({ onDone }: { onDone: () => void }) {
    const insets = useOptionalSafeAreaInsets();
    const styles = useThemedStyles(sheets);
    useEffect(() => {
        let live = true;
        // A screen reader was moved here, so for its user the message stays until the page changes.
        const timer = setTimeout(() => {
            AccessibilityInfo.isScreenReaderEnabled().then(on => on, () => false).then(on => { if (live && !on) onDone(); });
        }, PLAN_CONFIRMATION_MS);
        return () => { live = false; clearTimeout(timer); };
    }, [onDone]);
    const target = useRef<React.ComponentRef<typeof View>>(null);
    const focused = useRef(false);
    return <View testID="plan-active-confirmation" accessible accessibilityLabel={t('paywallOffer.active')}
        ref={target} onLayout={() => {
            if (target.current && !focused.current) {
                focused.current = true;
                AccessibilityInfo.sendAccessibilityEvent(target.current, 'focus');
            }
        }} pointerEvents="none" style={[styles.confirmation, { bottom: insets.bottom + TOAST_ABOVE_TAB_BAR }]}>
        <View style={styles.confirmationPill}><Text variant="callout" style={styles.fg}>{t('paywallOffer.active')}</Text></View>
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
    const packages = useMemo(() => generationPackages(billing.offerings), [billing.offerings]);
    const { plans } = useMemo(() => resolvePaidPlans(packages, catalog), [packages, catalog]);
    const offer = useOfferSelection(plans);
    const { chosen, changed } = offer;
    const ready = billing.status === 'ready' && catalogStatus === 'ready';
    const noPlans = !checking && ready && plans.length === 0;
    const showPlans = !checking && !unknown && plans.length > 0;
    const canBuy = billing.status === 'ready' && billing.canPurchase && billing.generationPurchaseReady && !!chosen && !changed && !purchase.busy;
    const notice = !showPlans ? null : !billing.canPurchase ? t('credits.notOpen') : changed ? t('paywallOffer.offerChanged') : !chosen ? t('paywallOffer.choose') : null;
    const status = billing.status === 'unavailable' ? t('paywallOffer.storeUnavailable') : offerStatusText(purchase.operation);
    function buy() {
        const pkg = packageForPlan(packages, chosen);
        // Final handoff: the package must still be exactly the offer the person reviewed, including eligibility and renewal price.
        if (!canBuy || !pkg || !chosen || subscriptionDays(pkg.product) === null) return;
        if (offerFingerprint(pkg.product, chosen.grant) !== offer.fingerprint) return;
        // The reviewed offer travels with the purchase and is checked again against a fresh catalog at the handoff.
        const accepted = acceptOffer(pkg, 'generation', chosen.grant);
        if (!accepted || accepted.fingerprint !== offer.fingerprint) return;
        purchase.start({ kind: 'plan', pkg, accepted });
    }
    function retryPlans() { void billing.refreshSales(); void billing.refreshGenerationAccess(); retryCatalog(); }
    const styles = useThemedStyles(sheets);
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
        notice={notice} status={status} canBuy={canBuy}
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
                <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{chosen?.trialDays === 3 ? t('credits.trial.line') : t('credits.hardPaywall.paidBody')}</Text>
                {!unknown && note.kind !== 'none' ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary} testID="hard-paywall-first-run-note">
                    {note.kind === 'savedPrice'
                        ? t('credits.hardPaywall.firstRun.savedPrice', { model: note.model, credits: note.credits })
                        : t('credits.hardPaywall.firstRun.saved')}
                </Text> : null}
            </View>
            {kind === 'video' ? <GoalPreviewStage presented={presented} models={live} /> : kind === 'image' ? <GoalImageExample models={live} /> : null}
            {!unknown && !showPlans && (checking || billing.status === 'loading' || catalogStatus === 'loading') ? <PricePlaceholder /> : null}
            {checking || (!unknown && billing.status === 'loading') ? <View style={styles.row}><ActivityIndicator color={styles.spinner.color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /><Text maxFontSizeMultiplier={0} style={styles.secondary}>{t('paywallOffer.checking')}</Text></View> : null}
            {unknown ? <View style={styles.block}>
                <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{t('paywallOffer.accessFailed')}</Text>
                <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{t('credits.hardPaywall.unavailable')}</Text>
                <OfferButton label={t('credits.hardPaywall.retry')} onPress={onRetry} />
            </View> : <>
                {catalogStatus === 'loading' ? <View style={styles.row}>
                    <ActivityIndicator color={styles.spinner.color} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary} accessibilityLiveRegion="polite">{t('credits.planDetails.loading')}</Text>
                </View> : catalogStatus === 'error' ? <View style={styles.block}>
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary} accessibilityRole="alert" accessibilityLiveRegion="polite">{t('credits.planDetails.failed')}</Text>
                    <OfferButton label={t('credits.planDetails.retry')} onPress={retryCatalog} />
                </View> : null}
                {noPlans ? <View style={styles.block}>
                    <Text maxFontSizeMultiplier={0} style={styles.fg}>{t('paywallOffer.loadFailed')}</Text>
                    <OfferButton label={t('paywallOffer.retry')} onPress={retryPlans} />
                </View> : null}
                {showPlans && changed && chosen ? <OfferButton label={[t('paywallOffer.review'), t(CADENCE_COPY[chosen.interval].offerPrice, { price: chosen.priceString })].join(' · ')} onPress={() => offer.choose(chosen.id)} disabled={purchase.busy} /> : null}
                {showPlans ? <PaidPlanCards examples={creationExamples(live)} publish={publish} plans={plans} cadence={offer.cadence} chosenId={chosen?.id ?? null} disabled={purchase.busy}
                    onCadence={offer.setCadence} onChoose={offer.choose} /> : null}
                {showPlans ? <OfferNotes /> : null}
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

// Yearly first and Starter when offered. The exact offer a choice was made at (product, price, currency, price text and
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

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        screen: { flex: 1, backgroundColor: c.canvas },
        confirmation: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
        confirmationPill: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: c.outline, backgroundColor: c.canvas },
        scroll: { flex: 1 },
        content: { width: '100%', maxWidth: 720, alignSelf: 'center', paddingHorizontal: OFFER.inset, paddingBottom: 24, gap: 20 },
        topBar: { alignItems: 'flex-end', backgroundColor: c.canvas, paddingBottom: 4 },
        header: { gap: 8 },
        rule: { width: 40, height: 3, borderRadius: 2, backgroundColor: c.accent },
        block: { gap: 8 },
        row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
        account: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
        spinner: { color: c.accent },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
    };
});
