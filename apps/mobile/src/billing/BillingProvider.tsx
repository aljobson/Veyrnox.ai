import { TrialPreview } from './TrialPreview';
import { isAccountChanged, type SessionTask } from '../auth/sessionTask';
import { captureEvent } from '../lib/analytics/events';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesOfferings, type PurchasesPackage } from 'react-native-purchases';
import { useAuth } from '../auth/AuthProvider';
import { ApiError } from '../lib/api';
import { generationPackages, revenueCatKey, generationPlanFor, isRetiredGenerationProduct, stayDiscountFor } from '../lib/billing';
import { getCacheUser } from '../lib/appCache';
import { confirmAccepted, matchesAccepted, type AcceptedOffer } from './acceptedOffer';
import { storeChargedNothing, storeReportedFailure } from './storeErrors';
import { applePurchases } from './applePurchases';
import { planRetryDue, recheckPlan } from './planRetry';
import { freshRecord, useFailedPackRelease } from './useFailedPackRelease';
import { useServerCatchUp } from './useServerCatchUp';
import { syncTrialReminder } from './trialReminder';
import { TRIAL_ELIGIBLE, TRIAL_USED, verifiedProduct, entitlementKey, planEntitled, restoreVerdict, type EntitlementKey, type RestoreVerdict } from './paidOffer';
import {
    blockingAttempt, chargedPacks, clearPendingAttempt, loadPendingAttempts, markAttemptFailed, markPackCharged, recordPendingAttempt,
    provesPendingPlan, reconcilePendingAttempts, transactionIdsFor, type AttemptEvidence, type ChargedPack,
} from './pendingAttempts';
import { awaitPackCredit, checkChargedPacks as checkCharged, publishBalanceAfterCredit } from './packCredit';
import {
    clearSettledPending, consumeClaim, currentEpoch, getPurchaseSnapshot, holdsNative, releaseNative, reserveNative, subscribePurchase, transactionMatches,
    type HandoffResult, type NativeLease, type StoreClaim,
} from './storePurchaseStore';
import { APP_ENV } from '../lib/config';

// Store billing is a build-time switch (ADR-0108); the server has its own flag and answers 404 while it is off.
const ENABLED = process.env.EXPO_PUBLIC_STORE_BILLING_ENABLED === 'true';
// Public SDK keys (not secrets). The Test Store key is for development without store accounts.
const API_KEY = revenueCatKey(__DEV__, APP_ENV, process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY,
    Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY);

export type BillingStatus = 'off' | 'loading' | 'ready' | 'unavailable';
export type PurchaseResult = 'purchased' | 'cancelled' | 'pending';
export type BillingSource = 'store' | 'web' | 'both' | 'complimentary' | null;

interface BillingValue {
    readonly status: BillingStatus;
    readonly offerings: PurchasesOfferings | null;
    // True once this signed-in account's secret customer id is set; until then buying is refused,
    // because a purchase under an anonymous id could never be credited.
    readonly canPurchase: boolean;
    readonly canRestore: boolean;
    readonly salesOpen: boolean;
    refreshSales(): Promise<boolean>;
    readonly publishActive: boolean;
    // The server itself has the plan. `publishActive` is also true while only the store has it, just after a purchase.
    readonly publishConfirmed: boolean;
    readonly publishAccessResolved: boolean;
    readonly publishSource: BillingSource;
    readonly publishPeriodEnd: string | null;
    readonly generationActive: boolean;
    readonly generationConfirmed: boolean;
    readonly generationAccessResolved: boolean;
    readonly generationSource: BillingSource;
    readonly generationPeriodEnd: string | null;
    // Generation subscriptions fail closed until the server has conclusively ruled out an
    // existing web plan. Credit-pack purchases use canPurchase and remain independent.
    readonly generationPurchaseReady: boolean;
    readonly paidAccess: boolean;
    readonly accessResolved: boolean;
    readonly activeProductIds: readonly string[];
    readonly managementURL: string | null;
    // Development only: why the store could not be reached.
    readonly debug: string | null;
    // Every native store call holds the one shared reservation: the caller's lease, or one taken here before any await.
    // Each carries the offer the person accepted, which is checked again right before the store sheet opens.
    purchase(pkg: PurchasesPackage, lease: NativeLease | undefined, accepted: AcceptedOffer): Promise<PurchaseResult>;
    purchaseStayOffer(pkg: PurchasesPackage, lease: NativeLease | undefined, accepted: AcceptedOffer): Promise<PurchaseResult>;
    // For a sheet RevenueCat Paywalls opens itself: the same final checks and durable record, under the sheet's lease.
    prepareStoreHandoff(pkg: PurchasesPackage, accepted: AcceptedOffer, lease: NativeLease): Promise<HandoffResult>;
    // `required` limits a reported success to that entitlement (Publish screens ask for 'publish').
    restore(lease?: NativeLease, required?: EntitlementKey): Promise<RestoreVerdict>;
    // Accepted only with a single-use claim from the live operation, for the same account, session and store binding.
    applyCustomerInfo(info: CustomerInfo, claim: StoreClaim | null | undefined): boolean;
    // A fresh read of the bound account's own store record, independent of any callback. False when it was not read.
    refreshStoreRecord(): Promise<boolean>;
    // The same from the store's server: the saved record can still hold a plan that has just ended.
    refetchStoreRecord(): Promise<boolean>;
    refreshGenerationAccess(): Promise<boolean>;
    refreshPublishAccess(): Promise<boolean>;
    refreshAccess(): Promise<boolean>;
    // Re-runs the store offerings load after it failed (the paywall's Retry).
    retryOfferings(): void;
    // Packs charged but not yet confirmed as credited. Each keeps blocking its own repeat purchase until the server says so.
    readonly chargedPacks: readonly ChargedPack[];
    // Asks the server once about every charged pack of the signed-in account (the Check again control).
    checkChargedPacks(): Promise<void>;
}

const NO_CHARGED: readonly ChargedPack[] = [];

const BillingContext = createContext<BillingValue>({
    status: 'off', offerings: null, canPurchase: false, canRestore: false, salesOpen: false, refreshSales: async () => false,
    publishActive: false, publishConfirmed: false, publishAccessResolved: false, publishSource: null, publishPeriodEnd: null,
    generationActive: false, generationConfirmed: false, generationAccessResolved: false, generationSource: null, generationPeriodEnd: null, generationPurchaseReady: false,
    paidAccess: false, accessResolved: false, activeProductIds: [], managementURL: null, debug: null,
    purchase: async () => 'cancelled', purchaseStayOffer: async () => 'cancelled', prepareStoreHandoff: async () => 'cancelled' as HandoffResult,
    restore: async () => 'unverified' as RestoreVerdict, applyCustomerInfo: () => false, refreshStoreRecord: async () => false, refetchStoreRecord: async () => false,
    refreshGenerationAccess: async () => false, refreshPublishAccess: async () => false, refreshAccess: async () => false, retryOfferings: () => undefined,
    chargedPacks: NO_CHARGED, checkChargedPacks: async () => undefined,
});

export const useBilling = () => useContext(BillingContext);

/**
 * Runs native store work under the shared reservation. A caller's lease must still be the live one for this account;
 * otherwise one is reserved synchronously here, so this must be called before the caller's first await.
 */
function underLease<T>(kind: NativeLease['kind'], lease: NativeLease | undefined, run: () => Promise<T>): Promise<T> {
    if (lease) {
        if (!holdsNative(lease) || lease.owner !== getCacheUser()) return Promise.reject(new Error('purchase_busy'));
        return run();
    }
    const own = reserveNative(kind);
    if (!own) return Promise.reject(new Error('purchase_busy'));
    return run().finally(() => releaseNative(own));
}

// Waits before each repeat of a failed purchase setup. After the last one, a return to the app or a store screen tries again.
const BIND_RETRY_MS: readonly number[] = [2_000, 5_000, 15_000, 60_000];

const PAYMENT_PENDING = '20'; // RevenueCat PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR (Ask to Buy, deferred payment)
export { storeChargedNothing };
const isPaymentPending = (err: unknown) => (err as { code?: unknown } | null)?.code === PAYMENT_PENDING;

const isPublishActive = (info: CustomerInfo) => Boolean(info.entitlements.active.publish);
const isGenerationActive = (info: CustomerInfo) => Boolean(info.entitlements.active.generation);

const emptyStore = (gen: number) => ({ gen, canRestore: false, publishActive: false, generationActive: false,
    publishPeriodEnd: null as string | null, generationPeriodEnd: null as string | null,
    productIds: [] as readonly string[], managementURL: null as string | null, resolved: false });
const emptyServer = (gen: number) => ({ gen, resolved: false, publishResolved: false, publishActive: false, publishSource: null as 'stripe' | 'store' | 'complimentary' | null,
    publishPeriodEnd: null as string | null, generationActive: false, generationPeriodEnd: null as string | null, generationResolved: false });
const storeInfo = (gen: number, info: CustomerInfo) => ({ gen, canRestore: true, publishActive: isPublishActive(info),
    generationActive: isGenerationActive(info), publishPeriodEnd: info.entitlements.active.publish?.expirationDate ?? null,
    generationPeriodEnd: info.entitlements.active.generation?.expirationDate ?? null,
    productIds: info.activeSubscriptions, managementURL: info.managementURL, resolved: true });

// The account, session or store binding changed since this work began: nothing it learns may be written.
const stale = (task: SessionTask, owner: string, binding: { gen: number } | null) =>
    !task.current() || owner !== getCacheUser() || binding?.gen !== task.gen;

const sourceOf = (storeActive: boolean, serverActive: boolean, serverSource?: 'stripe' | 'store' | 'complimentary' | null): BillingSource => {
    const store = storeActive || (serverActive && serverSource === 'store');
    const web = serverActive && serverSource !== 'store' && serverSource !== 'complimentary';
    if (store && web) return 'both';
    if (store) return 'store';
    if (web) return 'web';
    return serverActive && serverSource === 'complimentary' ? 'complimentary' : null;
};

export function BillingProvider({ children }: { children: ReactNode }) {
    const { status: authStatus, api, generation, beginSessionTask } = useAuth();
    const [status, setStatus] = useState<BillingStatus>(ENABLED && API_KEY ? 'loading' : 'off');
    const [offerings, setOfferings] = useState<PurchasesOfferings | null>(null);
    const [offeringsLoad, setOfferingsLoad] = useState(0);
    const retryOfferings = useCallback(() => { setStatus(previous => (previous === 'off' ? previous : 'loading')); setOfferingsLoad(count => count + 1); }, []);
    const [store, setStore] = useState(() => emptyStore(-1));
    const [server, setServer] = useState(() => emptyServer(-1));
    const currentStore = store.gen === generation ? store : emptyStore(generation);
    const currentServer = server.gen === generation ? server : emptyServer(generation);
    const { canRestore: storeReady, publishActive, generationActive, publishPeriodEnd: storePublishPeriodEnd,
        generationPeriodEnd: storeGenerationPeriodEnd, productIds: activeProductIds, managementURL, resolved: storeAccessResolved } = currentStore;
    const { publishActive: serverPublishActive, generationActive: serverGenerationActive,
        publishSource: serverPublishSource, publishPeriodEnd: serverPublishPeriodEnd, generationPeriodEnd: serverGenerationPeriodEnd,
        generationResolved: serverGenerationResolved, publishResolved: serverPublishResolved, resolved: serverAccessResolved } = currentServer;
    const [debug, setDebug] = useState<string | null>(null);
    const configured = useRef(false);
    const loggedIn = useRef(false);
    const bound = useRef<{ gen: number } | null>(null);
    const identityChain = useRef(Promise.resolve());
    const binding = useRef<object | null>(null);
    const bindRetries = useRef({ gen: -1, used: 0 });
    const [bindAttempt, setBindAttempt] = useState(0);
    const [sales, setSales] = useState({ gen: -1, open: false });
    const salesRead = useRef(0);
    const salesOpen = sales.gen === generation && sales.open;
    const canRestore = authStatus === 'signedIn' && storeReady;
    const canPurchase = canRestore && salesOpen;
    useFailedPackRelease(canRestore, bound, beginSessionTask);

    const readCustomer = useCallback(async (task: SessionTask) => {
        const read = ++salesRead.current;
        try {
            const customer = await api.request<{ rc_customer_id: string; sales_open?: boolean }>(
                '/api/v1/store-purchases/customer', { cache: 'no-store' }, { task });
            if (!task.current()) throw new Error('sales_closed');
            if (read === salesRead.current) setSales({ gen: task.gen, open: customer.sales_open === true });
            return customer;
        } catch (error) {
            if (task.current() && read === salesRead.current) setSales({ gen: task.gen, open: false });
            throw error;
        }
    }, [api]);

    const refreshSales = useCallback(async () => {
        const task = beginSessionTask();
        if (!ENABLED || !API_KEY || authStatus !== 'signedIn' || !task.current()) return false;
        try {
            const open = (await readCustomer(task)).sales_open === true;
            // The server answers again, but the setup that failed earlier left the store without this account.
            if (task.current() && configured.current && bound.current?.gen !== task.gen && !binding.current) {
                bindRetries.current = { gen: task.gen, used: 0 };
                setBindAttempt(count => count + 1);
            }
            return open;
        } catch { return false; }
    }, [authStatus, beginSessionTask, readCustomer]);

    const ensureSalesOpen = useCallback(async (task: SessionTask) => {
        try {
            const customer = await readCustomer(task);
            if (task.current() && bound.current?.gen === task.gen && customer.sales_open === true) return;
        } catch { /* A failed fresh read must close sales, even if the cached state was open. */ }
        throw new Error('sales_closed');
    }, [readCustomer]);

    // Charged packs whose credits the server has not confirmed. Only the server's own `credited` answer releases one.
    const [charged, setCharged] = useState<{ gen: number; packs: readonly ChargedPack[] }>({ gen: -1, packs: NO_CHARGED });
    const chargedNow = charged.gen === generation ? charged.packs : NO_CHARGED;
    const publishCharged = useCallback((task: SessionTask, owner: string) => {
        if (task.current() && owner === getCacheUser()) setCharged({ gen: task.gen, packs: chargedPacks(owner) });
    }, []);
    const followCharged = useCallback(async (task: SessionTask = beginSessionTask()): Promise<void> => {
        const owner = getCacheUser();
        if (!owner || authStatus !== 'signedIn' || !task.current()) return;
        const released = await checkCharged(api, owner);
        publishCharged(task, owner);
        if (released > 0) clearSettledPending();
        if (task.current()) await publishBalanceAfterCredit(api, owner, released);
    }, [api, authStatus, beginSessionTask, publishCharged]);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') return;
            clearSettledPending();
            void refreshSales();
            void followCharged().catch(() => undefined);
        });
        return () => subscription.remove();
    }, [refreshSales, followCharged]);

    // A pack purchase that has just ended may have recorded or released its own charge: show the packs as they now stand.
    useEffect(() => subscribePurchase(() => {
        const { phase, kind, owner } = getPurchaseSnapshot();
        if (phase === 'done' && kind === 'pack' && owner) publishCharged(beginSessionTask(), owner);
    }), [beginSessionTask, publishCharged]);

    // App start and every sign-in: check the account's charged packs once.
    useEffect(() => { void followCharged().catch(() => undefined); }, [followCharged, generation]);


    const refreshGenerationAccess = useCallback(async (task: SessionTask = beginSessionTask()): Promise<boolean> => {
        if (!task.current()) return false;
        const owner = getCacheUser();
        if (!owner) throw new Error('generation_access_unresolved');
        try {
            const response = await api.request<{ subscription?: { status?: unknown; current_period_end?: unknown } | null }>('/api/v1/subscriptions', {}, { task });
            if (!task.current()) return false;
            if (owner !== getCacheUser()) throw new Error('generation_access_unresolved');
            const subscriptionStatus = response?.subscription?.status;
            const active = subscriptionStatus === 'active' || subscriptionStatus === 'past_due';
            const periodEnd = typeof response?.subscription?.current_period_end === 'string' ? response.subscription.current_period_end : null;
            setServer(previous => ({ ...(previous.gen === task.gen ? previous : emptyServer(task.gen)), generationActive: active,
                generationPeriodEnd: periodEnd, generationResolved: true }));
            return active;
        } catch (error) {
            if (!task.current() || isAccountChanged(error)) return false;
            if (owner === getCacheUser()) {
                setServer(previous => ({ ...(previous.gen === task.gen ? previous : emptyServer(task.gen)), generationActive: false,
                    generationPeriodEnd: null, generationResolved: false }));
            }
            throw error;
        }
    }, [api, beginSessionTask]);

    const refreshPublishAccess = useCallback(async (task: SessionTask = beginSessionTask()): Promise<boolean> => {
        if (!task.current()) return false;
        try {
            const value = await api.request<{ entitlement?: { tier?: unknown; subscription?: {
                source?: unknown; current_period_end?: unknown;
            } | null } }>('/api/v1/social/plan', {}, { task });
            if (!task.current()) return false;
            const tier = value?.entitlement?.tier;
            // Only a named tier is evidence: anything else leaves Publish access unresolved (and Publish unpurchasable).
            if (tier !== 'publish' && tier !== 'free') throw new Error('publish_access_unresolved');
            const active = tier === 'publish';
            const rawSource = value?.entitlement?.subscription?.source;
            const source = rawSource === 'stripe' || rawSource === 'store' || rawSource === 'complimentary' ? rawSource : null;
            const rawPeriodEnd = value?.entitlement?.subscription?.current_period_end;
            const periodEnd = typeof rawPeriodEnd === 'string' ? rawPeriodEnd : null;
            setServer(previous => ({ ...(previous.gen === task.gen ? previous : emptyServer(task.gen)), publishActive: active,
                publishSource: source, publishPeriodEnd: periodEnd, publishResolved: true }));
            return active;
        } catch (error) {
            if (!task.current() || isAccountChanged(error)) return false;
            setServer(previous => ({ ...(previous.gen === task.gen ? previous : emptyServer(task.gen)), publishActive: false,
                publishSource: null, publishPeriodEnd: null, publishResolved: false }));
            throw error;
        }
    }, [api, beginSessionTask]);

    // The credits arrive with the plan, in one server step, so the balance is read again when the plan is.
    const publishPlanCredits = useCallback(() => {
        const owner = getCacheUser();
        if (owner) void publishBalanceAfterCredit(api, owner, 1);
    }, [api]);
    useServerCatchUp(generationActive, serverGenerationActive, refreshGenerationAccess, publishPlanCredits);
    useServerCatchUp(publishActive, serverPublishActive, refreshPublishAccess);

    const refreshAccess = useCallback(async (task: SessionTask = beginSessionTask()): Promise<boolean> => {
        if (authStatus !== 'signedIn' || !task.current()) return false;
        const [generationResult, publishResult] = await Promise.allSettled([
            refreshGenerationAccess(task), refreshPublishAccess(task),
        ]);
        const resolved = generationResult.status === 'fulfilled' && publishResult.status === 'fulfilled';
        if (task.current()) setServer(previous => ({ ...(previous.gen === task.gen ? previous : emptyServer(task.gen)), resolved }));
        return resolved;
    }, [authStatus, beginSessionTask, refreshGenerationAccess, refreshPublishAccess]);

    // The bound account's own store record settles its unreconciled purchases (never another account's).
    const reconcile = useCallback((owner: string | null | undefined, info: CustomerInfo | null | undefined) => {
        if (!owner || !info) return;
        void loadPendingAttempts().then(() => {
            if (getCacheUser() !== owner) return undefined;
            // A plan bought on this phone that the store confirms only now is still a trial that just started.
            void syncTrialReminder(info, provesPendingPlan(owner, info));
            return reconcilePendingAttempts(owner, info);
        }).catch(() => undefined);
    }, []);

    // The customer-info listener is registered once and outlives offerings reloads (Retry), so it follows the
    // provider's mount, not a single run of the effect below.
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    useEffect(() => {
        if (!ENABLED || !API_KEY) return;
        let cancelled = false;
        const onInfo = () => {
            const task = beginSessionTask();
            if (!mounted.current || bound.current?.gen !== task.gen) return;
            const owner = getCacheUser();
            void Purchases.getCustomerInfo().then(info => {
                if (mounted.current && task.current() && bound.current?.gen === task.gen && owner === getCacheUser()) {
                    setStore(storeInfo(task.gen, info)); reconcile(owner, info);
                }
            }).catch(() => undefined);
        };
        (async () => {
            try {
                if (!configured.current) {
                    Purchases.configure({ apiKey: API_KEY });
                    configured.current = true;
                    Purchases.addCustomerInfoUpdateListener(onInfo);
                }
                const all = await Purchases.getOfferings();
                const ids = Platform.OS === 'ios' ? Object.values(all.all).flatMap(o => o.availablePackages
                    .filter(pkg => pkg?.product?.introPrice).map(pkg => pkg.product.identifier)) : [];
                const statuses = ids.length ? await Purchases.checkTrialOrIntroductoryPriceEligibility([...new Set(ids)]).catch(() => null) : null;
                if (!cancelled) {
                    // Some stores return packages before their products are available.
                    const clean = (offering: NonNullable<PurchasesOfferings['current']>) => ({
                        ...offering, availablePackages: offering.availablePackages.filter(pkg => pkg?.product).map(pkg =>
                            statuses && pkg.product.introPrice ? { ...pkg, product: verifiedProduct(pkg.product, statuses[pkg.product.identifier]?.status ?? 0) } : pkg),
                    });
                    setOfferings({ ...all, current: all.current ? clean(all.current) : null,
                        all: Object.fromEntries(Object.entries(all.all).map(([id, offering]) => [id, clean(offering)])) });
                    setStatus('ready');
                }
            } catch (err) {
                if (!cancelled) {
                    setOfferings(null);
                    setStatus('unavailable');
                    if (__DEV__) setDebug(String((err as Error)?.message ?? err));
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [beginSessionTask, offeringsLoad, reconcile]);

    // Serialize SDK identities: a late login must finish before the next login/logout.
    useEffect(() => {
        const task = beginSessionTask();
        if (task.gen !== generation || !task.current() || !ENABLED || !API_KEY || !configured.current) return;
        let cancelled = false;
        let retry: ReturnType<typeof setTimeout> | undefined;
        const live = () => !cancelled && task.current();
        const run = {};
        const settle = () => { if (binding.current === run) binding.current = null; };
        const failed = (err: unknown) => {
            settle();
            if (!live() || isAccountChanged(err)) return;
            setStore({ ...emptyStore(task.gen), resolved: true });
            if (err instanceof ApiError && err.status === 404) return;
            console.warn('[billing] customer id failed');
            // Only a retry that runs is counted: at launch this effect runs again when the offerings arrive.
            const used = bindRetries.current.gen === task.gen ? bindRetries.current.used : 0;
            if (authStatus !== 'signedIn' || used >= BIND_RETRY_MS.length) return;
            retry = setTimeout(() => {
                if (!live()) return;
                bindRetries.current = { gen: task.gen, used: used + 1 };
                setBindAttempt(attempt => attempt + 1);
            }, BIND_RETRY_MS[used]);
        };
        const enqueue = (step: () => Promise<void>) => {
            identityChain.current = identityChain.current.then(step).then(settle, failed);
        };
        if (authStatus === 'signedIn') {
            binding.current = run;
            void readCustomer(task).then(({ rc_customer_id }) => {
                if (!live()) return;
                enqueue(async () => {
                    if (!live()) return;
                    if (bound.current?.gen !== task.gen) bound.current = null;
                    const { customerInfo } = await Purchases.logIn(rc_customer_id);
                    loggedIn.current = true;
                    if (!live()) return;
                    bound.current = { gen: task.gen };
                    bindRetries.current = { gen: task.gen, used: 0 };
                    setStore(storeInfo(task.gen, customerInfo));
                    reconcile(task.user, customerInfo);
                });
            }).catch(failed);
        } else {
            setStore(emptyStore(task.gen));
            enqueue(async () => {
                if (!live()) return;
                bound.current = null;
                if (loggedIn.current) {
                    loggedIn.current = false;
                    await Purchases.logOut().catch(() => undefined);
                }
            });
        }
        return () => { cancelled = true; clearTimeout(retry); settle(); };
    }, [authStatus, readCustomer, status, generation, beginSessionTask, reconcile, bindAttempt]);

    // Website and other-store access is owned by the same rendered generation.
    useEffect(() => {
        const task = beginSessionTask();
        if (task.gen !== generation || !task.current()) return;
        if (authStatus !== 'signedIn') {
            setServer(emptyServer(task.gen));
            return;
        }
        void refreshAccess(task);
    }, [authStatus, refreshAccess, generation, beginSessionTask]);

    // A fresh read of the bound account's own store record: the only source that may settle pending attempts.
    const refreshStoreRecord = useCallback(async (task: SessionTask = beginSessionTask(), read = () => Purchases.getCustomerInfo()) => {
        const owner = getCacheUser();
        if (!owner || !task.current() || bound.current?.gen !== task.gen) return false;
        try {
            const info = await read();
            if (!task.current() || bound.current?.gen !== task.gen || owner !== getCacheUser()) return false;
            setStore(storeInfo(task.gen, info)); reconcile(owner, info);
            return true;
        } catch { return false; } // The listener and the next launch read it again.
    }, [beginSessionTask, reconcile]);
    const refetchStoreRecord = useCallback(() => refreshStoreRecord(undefined, freshRecord), [refreshStoreRecord]);

    // Everything that must still hold at the moment a store sheet opens, ending with the unresolved handoff durably
    // recorded. Any failure throws or returns before the record, so no sheet opens without its pending protection. On
    // success it returns the durable id that binds this attempt's terminal events.
    const prepareHandoff = useCallback(async (pkg: PurchasesPackage, accepted: AcceptedOffer, task: SessionTask, owner: string): Promise<{ attemptId: string } | 'pending' | 'cancelled'> => {
        const productId = pkg.product.identifier;
        if (!matchesAccepted(pkg, accepted)) throw new Error('offer_unavailable');
        const kind = accepted.kind === 'pack' ? 'pack' : 'plan';
        if (accepted.kind === 'generation' && (generationActive || await refreshGenerationAccess(task))) {
            if (!task.current()) return 'cancelled';
            throw new Error('generation_already_active');
        }
        // Publish needs fresh, positive evidence that this account is on the free tier; an unknown answer throws.
        if (accepted.kind === 'publish' && (publishActive || await refreshPublishAccess(task))) {
            if (!task.current()) return 'cancelled';
            throw new Error('publish_already_active');
        }
        if (stale(task, owner, bound.current)) return 'cancelled';
        // An unreadable ledger is unresolved, never "nothing pending".
        if (!(await loadPendingAttempts())) throw new Error('pending_unresolved');
        if (stale(task, owner, bound.current)) return 'cancelled';
        // A pack reads the account's store history first and settles what it proves against existing attempts, so a
        // transaction from an earlier, unrecorded charge ties that attempt (and blocks) rather than becoming baseline.
        let history: CustomerInfo | null = null;
        if (kind === 'pack') {
            history = await Purchases.getCustomerInfo();
            if (stale(task, owner, bound.current)) return 'cancelled';
            await reconcilePendingAttempts(owner, history);
            if (stale(task, owner, bound.current)) return 'cancelled';
        }
        if (kind === 'plan' && planRetryDue(owner, productId)) {
            const checked = await recheckPlan(owner, productId, freshRecord, () => !stale(task, owner, bound.current));
            if (stale(task, owner, bound.current)) return 'cancelled';
            if (checked.info) setStore(storeInfo(task.gen, checked.info));
            if (!checked.free) return 'pending';
        }
        const blocking = blockingAttempt(owner, productId);
        if (blocking === 'unresolved') throw new Error('pending_unresolved');
        if (blocking) return 'pending';
        await ensureSalesOpen(task);
        // Never open a paid sheet if eligibility changed since the person reviewed the card. A stay discount never uses the
        // trial, but a store account that could still start one has never subscribed, so it cannot have the discount.
        // An unknown answer refuses it too: only a used trial proves an earlier subscription.
        if (Platform.OS === 'ios' && pkg.product.introPrice) {
            const result = await Purchases.checkTrialOrIntroductoryPriceEligibility([productId]);
            const status = result[productId]?.status ?? 0;
            if (accepted.kind === 'stay' && status !== TRIAL_USED) throw new Error(status === TRIAL_ELIGIBLE ? 'stay_offer_ineligible' : 'stay_offer_unavailable');
            const product = verifiedProduct(pkg.product, status);
            if (accepted.kind !== 'stay' && !matchesAccepted({ ...pkg, product }, accepted)) throw new Error('offer_unavailable');
        }
        if (!(await confirmAccepted(pkg, accepted, api))) throw new Error('offer_unavailable');
        let evidence: AttemptEvidence = {};
        if (kind === 'pack') {
            // The transactions this account already had for this pack, read before any record, so an earlier purchase
            // can never settle this one.
            // An unread phone list does not stop the purchase; it only means a refusal never unlocks by time.
            const [balance, listed] = await Promise.all([api.getBalance(),
                Platform.OS === 'ios' ? applePurchases(productId).catch(() => null) : null]);
            evidence = { baseline: transactionIdsFor(history, productId), credits: accepted.grant, balanceBefore: balance.balance, appleIds: listed?.ids ?? null };
        }
        if (stale(task, owner, bound.current)) return 'cancelled';
        const attemptId = await recordPendingAttempt(owner, productId, kind, evidence);
        if (!attemptId) throw new Error('pending_unresolved');
        if (stale(task, owner, bound.current) || !matchesAccepted(pkg, accepted)) {
            await clearPendingAttempt(owner, attemptId); // Recorded, but no sheet will open for it.
            if (!task.current()) return 'cancelled';
            throw new Error('offer_unavailable');
        }
        return { attemptId };
    }, [api, ensureSalesOpen, generationActive, publishActive, refreshGenerationAccess, refreshPublishAccess]);

    const prepareStoreHandoff = useCallback(async (pkg: PurchasesPackage, accepted: AcceptedOffer, lease: NativeLease): Promise<HandoffResult> => {
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        if (!holdsNative(lease) || lease.owner !== owner) throw new Error('purchase_busy');
        const ready = await prepareHandoff(pkg, accepted, task, owner);
        return typeof ready === 'string' ? ready : 'ok';
    }, [beginSessionTask, canRestore, prepareHandoff]);

    // A store error before proof: only a definitive "nothing charged" clears the attempt; anything else stays pending.
    const storeFailed = useCallback(async (err: unknown, task: SessionTask, owner: string, attemptId: string, product: string): Promise<PurchaseResult> => {
        if (isPaymentPending(err)) return 'pending'; // Deferred by the store: the attempt stays until reconciled.
        if (!storeChargedNothing(err)) {
            if (task.current()) captureEvent('purchase_finished', { product, outcome: 'failed' });
            if (storeReportedFailure(err)) await markAttemptFailed(owner, attemptId);
            void refreshStoreRecord(task);
            return 'pending';
        }
        // Only this attempt, by its durable id, and only while it has no recorded charge.
        await clearPendingAttempt(owner, attemptId);
        const cancelled = (err as { userCancelled?: boolean }).userCancelled === true;
        if (task.current()) captureEvent('purchase_finished', { product, outcome: cancelled ? 'cancelled' : 'failed' });
        if (cancelled) return 'cancelled';
        throw err;
    }, [refreshStoreRecord]);

    // Nothing from the purchase result is written until it proves this exact purchase for this account; otherwise the
    // account's store record is read again on its own and the attempt stays pending.
    const settlePurchase = useCallback(async (result: { customerInfo: CustomerInfo; transaction?: { productIdentifier?: string; transactionIdentifier?: string } | null },
        task: SessionTask, owner: string, productId: string, kind: 'plan' | 'pack', attemptId: string): Promise<PurchaseResult> => {
        if (stale(task, owner, bound.current)) return 'pending';
        // A result without a readable store record proves nothing and writes nothing.
        if (!result?.customerInfo || typeof result.customerInfo !== 'object') { void refreshStoreRecord(task); return 'pending'; }
        const proven = kind === 'plan' ? planEntitled(result.customerInfo, productId)
            // True only once the tie to this exact transaction has reached storage.
            : transactionMatches(result.transaction?.productIdentifier, productId)
                && await markPackCharged(owner, productId, result.transaction?.transactionIdentifier, 'store',
                    transactionIdsFor(result.customerInfo, productId));
        captureEvent('purchase_finished', { product: kind === 'plan' ? 'subscription' : 'pack', outcome: 'succeeded' });
        if (!proven) { void refreshStoreRecord(task); return 'pending'; }
        setStore(storeInfo(task.gen, result.customerInfo));
        if (kind === 'plan') void syncTrialReminder(result.customerInfo, true);
        // A plan settles on its exact entitlement. A pack stays charged until the server confirms its credits, polled on
        // a bounded schedule; the account's pending state shows the charged pack meanwhile.
        if (kind === 'plan') await clearPendingAttempt(owner, attemptId);
        else {
            publishCharged(task, owner);
            const transactionId = result.transaction?.transactionIdentifier;
            if (typeof transactionId === 'string') {
                void awaitPackCredit(api, owner, transactionId, 'store', { stillOwner: () => task.current() && owner === getCacheUser() })
                    .then(async credited => {
                        publishCharged(task, owner);
                        if (credited) clearSettledPending();
                        if (task.current()) await publishBalanceAfterCredit(api, owner, credited ? 1 : 0);
                    }).catch(() => undefined);
            }
        }
        return 'purchased';
    }, [api, publishCharged, refreshStoreRecord]);

    const purchase = useCallback(async (pkg: PurchasesPackage, lease: NativeLease | undefined, accepted: AcceptedOffer): Promise<PurchaseResult> => {
        const productId = pkg.product.identifier;
        if (isRetiredGenerationProduct(productId)) throw new Error('billing_not_ready');
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        // The final paid-only gate: the package must still be exactly the offer the person accepted.
        if (!accepted || accepted.kind === 'stay' || !matchesAccepted(pkg, accepted)) throw new Error('offer_unavailable');
        const kind = accepted.kind === 'pack' ? 'pack' : 'plan';
        const product = kind === 'plan' ? 'subscription' : 'pack';
        return underLease('purchase', lease, async () => {
            const ready = await prepareHandoff(pkg, accepted, task, owner);
            if (typeof ready === 'string') return ready;
            captureEvent('purchase_started', { product });
            let result: Awaited<ReturnType<typeof Purchases.purchasePackage>>;
            try { result = await Purchases.purchasePackage(pkg); }
            catch (err) { return storeFailed(err, task, owner, ready.attemptId, product); }
            // The store has charged: a failure in our own bookkeeping afterwards is pending, never a failed purchase.
            try { return await settlePurchase(result, task, owner, productId, kind, ready.attemptId); }
            catch { void refreshStoreRecord(task); return 'pending'; }
        });
    }, [canRestore, beginSessionTask, prepareHandoff, storeFailed, settlePurchase, refreshStoreRecord]);

    const purchaseStayOffer = useCallback(async (pkg: PurchasesPackage, lease: NativeLease | undefined, accepted: AcceptedOffer): Promise<PurchaseResult> => {
        const productId = pkg.product.identifier;
        if (isRetiredGenerationProduct(productId)) throw new Error('billing_not_ready');
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        // Verified terms only: the accepted stay offer, a full-price base product and a well-formed discount.
        const offered = stayDiscountFor(pkg);
        if (!accepted || accepted.kind !== 'stay' || !matchesAccepted(pkg, accepted) || !offered) throw new Error('stay_offer_unavailable');
        // The store's own object, which the signed offer needs.
        const discount = pkg.product.discounts?.find((item) => item.identifier === offered.identifier);
        if (!discount) throw new Error('stay_offer_unavailable');
        return underLease('purchase', lease, async () => {
            const offer = await Purchases.getPromotionalOffer(pkg.product, discount);
            if (stale(task, owner, bound.current)) return 'cancelled';
            if (!offer) throw new Error('stay_offer_ineligible');
            const ready = await prepareHandoff(pkg, accepted, task, owner);
            if (typeof ready === 'string') return ready;
            captureEvent('purchase_started', { product: 'subscription' });
            let result: Awaited<ReturnType<typeof Purchases.purchaseDiscountedPackage>>;
            try { result = await Purchases.purchaseDiscountedPackage(pkg, offer); }
            catch (err) { return storeFailed(err, task, owner, ready.attemptId, 'subscription'); }
            try { return await settlePurchase(result, task, owner, productId, 'plan', ready.attemptId); }
            catch { void refreshStoreRecord(task); return 'pending'; }
        });
    }, [canRestore, beginSessionTask, prepareHandoff, storeFailed, settlePurchase, refreshStoreRecord]);

    const restore = useCallback(async (lease?: NativeLease, required?: EntitlementKey): Promise<RestoreVerdict> => {
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        return underLease('restore', lease, async () => {
            const info = await Purchases.restorePurchases();
            // A restore that lands after an account switch proves nothing about the account now signed in.
            if (stale(task, owner, bound.current)) return 'unverified';
            setStore(storeInfo(task.gen, info));
            // Only what this account's own record proves is settled, attempt by attempt; nothing is cleared wholesale.
            reconcile(owner, info);
            return restoreVerdict(info, required);
        });
    }, [canRestore, beginSessionTask, reconcile]);

    // RevenueCat's dashboard Paywall performs StoreKit itself. Its CustomerInfo is written only with a claim the live
    // operation issued after matching the callback (product, proof, lease, session, epoch), and only once.
    const applyCustomerInfo = useCallback((info: CustomerInfo, claim: StoreClaim | null | undefined) => {
        const task = beginSessionTask();
        if (!claim || !task.current() || bound.current?.gen !== task.gen) return false;
        const origin = consumeClaim(claim);
        if (!origin || origin.gen !== task.gen || origin.owner !== getCacheUser() || origin.epoch !== currentEpoch()) return false;
        setStore(storeInfo(task.gen, info));
        return true;
    }, [beginSessionTask]);

    const publishEntitled = publishActive || serverPublishActive;
    const generationEntitled = generationActive || serverGenerationActive;
    const publishAccessResolved = storeAccessResolved && serverPublishResolved;
    const publishSource = sourceOf(publishActive, serverPublishActive, serverPublishSource);
    const generationSource = sourceOf(generationActive, serverGenerationActive);
    const publishPeriodEnd = publishSource === 'store' ? storePublishPeriodEnd : serverPublishPeriodEnd ?? storePublishPeriodEnd;
    const generationPeriodEnd = generationSource === 'store' ? storeGenerationPeriodEnd : serverGenerationPeriodEnd ?? storeGenerationPeriodEnd;
    const generationPurchaseReady = canPurchase && serverGenerationResolved && !generationEntitled;
    const paidAccess = publishEntitled || generationEntitled;
    const paidAccessResolved = storeAccessResolved || serverAccessResolved;

    const value = useMemo(
        () => ({ status, offerings, canPurchase, canRestore, salesOpen, refreshSales,
            publishActive: publishEntitled, publishConfirmed: serverPublishActive, publishAccessResolved, publishSource, publishPeriodEnd,
            generationActive: generationEntitled, generationConfirmed: serverGenerationActive, generationAccessResolved: serverGenerationResolved, generationSource, generationPeriodEnd,
            generationPurchaseReady, paidAccess, accessResolved: paidAccessResolved, activeProductIds, managementURL, debug,
            purchase, purchaseStayOffer, prepareStoreHandoff, restore, applyCustomerInfo, refreshStoreRecord, refetchStoreRecord,
            refreshGenerationAccess, refreshPublishAccess, refreshAccess, retryOfferings, chargedPacks: chargedNow, checkChargedPacks: followCharged }),
        [status, offerings, canPurchase, canRestore, salesOpen, refreshSales, publishEntitled, serverPublishActive, publishAccessResolved, publishSource, publishPeriodEnd,
            generationEntitled, serverGenerationActive, serverGenerationResolved, generationSource, generationPeriodEnd, generationPurchaseReady, paidAccess, paidAccessResolved,
            activeProductIds, managementURL, debug, purchase, purchaseStayOffer, prepareStoreHandoff, restore, applyCustomerInfo, refreshStoreRecord, refetchStoreRecord,
            refreshGenerationAccess, refreshPublishAccess, refreshAccess, retryOfferings, chargedNow, followCharged],
    );
    return <BillingContext.Provider value={value}>
        <TrialPreview.Provider value={{ packages: generationPackages(offerings) }}>
            {children}
        </TrialPreview.Provider>
    </BillingContext.Provider>;
}
