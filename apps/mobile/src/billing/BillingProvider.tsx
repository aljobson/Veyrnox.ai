import { isAccountChanged, type SessionTask } from '../auth/sessionTask';
import { captureEvent } from '../lib/analytics/events';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import Purchases, { type CustomerInfo, type PurchasesOfferings, type PurchasesPackage } from 'react-native-purchases';
import { useAuth } from '../auth/AuthProvider';
import { ApiError } from '../lib/api';
import { revenueCatKey, generationPlanFor, isRetiredGenerationProduct, stayDiscountFor } from '../lib/billing';
import { getCacheUser } from '../lib/appCache';
import { entitlementKey, paidOnlyTerms, planEntitled, restoreVerdict, type EntitlementKey, type RestoreVerdict } from './paidOffer';
import { blockingAttempt, clearPendingAttempt, clearPendingForOwner, loadPendingAttempts, recordPendingAttempt, reconcilePendingAttempts } from './pendingAttempts';
import { currentEpoch, holdsNative, releaseNative, reserveNative, transactionMatches, type NativeLease, type PurchaseOrigin } from './storePurchaseStore';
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
    readonly publishAccessResolved: boolean;
    readonly publishSource: BillingSource;
    readonly publishPeriodEnd: string | null;
    readonly generationActive: boolean;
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
    purchase(pkg: PurchasesPackage, lease?: NativeLease): Promise<PurchaseResult>;
    purchaseStayOffer(pkg: PurchasesPackage, lease?: NativeLease): Promise<PurchaseResult>;
    // `required` limits a reported success to that entitlement (Publish screens ask for 'publish').
    restore(lease?: NativeLease, required?: EntitlementKey): Promise<RestoreVerdict>;
    // Accepted only from the operation that started it, for the same account, session and store binding.
    applyCustomerInfo(info: CustomerInfo, origin: PurchaseOrigin | null | undefined): boolean;
    refreshGenerationAccess(): Promise<boolean>;
    refreshAccess(): Promise<boolean>;
    // Re-runs the store offerings load after it failed (the paywall's Retry).
    retryOfferings(): void;
}

const BillingContext = createContext<BillingValue>({
    status: 'off', offerings: null, canPurchase: false, canRestore: false, salesOpen: false, refreshSales: async () => false,
    publishActive: false, publishAccessResolved: false, publishSource: null, publishPeriodEnd: null,
    generationActive: false, generationAccessResolved: false, generationSource: null, generationPeriodEnd: null, generationPurchaseReady: false,
    paidAccess: false, accessResolved: false, activeProductIds: [], managementURL: null, debug: null,
    purchase: async () => 'cancelled', purchaseStayOffer: async () => 'cancelled', restore: async () => 'unverified' as RestoreVerdict, applyCustomerInfo: () => false,
    refreshGenerationAccess: async () => false, refreshAccess: async () => false, retryOfferings: () => undefined,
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

const PAYMENT_PENDING = '20'; // RevenueCat PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR (Ask to Buy, deferred payment)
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
    const [sales, setSales] = useState({ gen: -1, open: false });
    const salesRead = useRef(0);
    const salesOpen = sales.gen === generation && sales.open;
    const canRestore = authStatus === 'signedIn' && storeReady;
    const canPurchase = canRestore && salesOpen;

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
        try { return (await readCustomer(task)).sales_open === true; }
        catch { return false; }
    }, [authStatus, beginSessionTask, readCustomer]);

    const ensureSalesOpen = useCallback(async (task: SessionTask) => {
        try {
            const customer = await readCustomer(task);
            if (task.current() && bound.current?.gen === task.gen && customer.sales_open === true) return;
        } catch { /* A failed fresh read must close sales, even if the cached state was open. */ }
        throw new Error('sales_closed');
    }, [readCustomer]);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') void refreshSales();
        });
        return () => subscription.remove();
    }, [refreshSales]);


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
        void loadPendingAttempts().then(() => { if (getCacheUser() === owner) reconcilePendingAttempts(owner, info); });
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
                if (!cancelled) {
                    // Some stores return packages before their products are available.
                    const clean = (offering: NonNullable<PurchasesOfferings['current']>) => ({
                        ...offering, availablePackages: offering.availablePackages.filter(pkg => pkg?.product),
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
        const live = () => !cancelled && task.current();
        const enqueue = (step: () => Promise<void>) => {
            identityChain.current = identityChain.current.then(step).catch(err => {
                if (!live() || isAccountChanged(err)) return;
                setStore({ ...emptyStore(task.gen), resolved: true });
                if (!(err instanceof ApiError && err.status === 404)) console.warn('[billing] customer id failed');
            });
        };
        if (authStatus === 'signedIn') {
            void readCustomer(task).then(({ rc_customer_id }) => {
                if (!live()) return;
                enqueue(async () => {
                    if (!live()) return;
                    if (bound.current?.gen !== task.gen) bound.current = null;
                    const { customerInfo } = await Purchases.logIn(rc_customer_id);
                    loggedIn.current = true;
                    if (!live()) return;
                    bound.current = { gen: task.gen };
                    setStore(storeInfo(task.gen, customerInfo));
                    reconcile(task.user, customerInfo);
                });
            }).catch(err => {
                if (!live() || isAccountChanged(err)) return;
                setStore({ ...emptyStore(task.gen), resolved: true });
                if (!(err instanceof ApiError && err.status === 404)) console.warn('[billing] customer id failed');
            });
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
        return () => { cancelled = true; };
    }, [authStatus, readCustomer, status, generation, beginSessionTask, reconcile]);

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

    const purchase = useCallback(async (pkg: PurchasesPackage, lease?: NativeLease): Promise<PurchaseResult> => {
        const productId = pkg.product.identifier;
        if (isRetiredGenerationProduct(productId)) throw new Error('billing_not_ready');
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        // The final paid-only gate: an intro, trial, free phase or malformed price never reaches the store.
        if (paidOnlyTerms(pkg.product) !== 'ok') throw new Error('offer_unavailable');
        const publishPlan = entitlementKey(productId) === 'publish';
        // A plan is known by its product family, not by an optional store field that may be missing.
        const plan = generationPlanFor(productId) !== null || publishPlan;
        const product = plan || pkg.product.subscriptionPeriod ? 'subscription' : 'pack';
        return underLease('purchase', lease, async () => {
            if (generationPlanFor(productId) !== null && (generationActive || await refreshGenerationAccess(task))) {
                if (!task.current()) return 'cancelled';
                throw new Error('generation_already_active');
            }
            // Publish needs positive evidence that this account is on the free tier; an unknown answer throws.
            if (publishPlan && (publishActive || await refreshPublishAccess(task))) {
                if (!task.current()) return 'cancelled';
                throw new Error('publish_already_active');
            }
            await loadPendingAttempts();
            if (!task.current() || owner !== getCacheUser()) return 'cancelled';
            // An unreconciled earlier attempt (even from before a relaunch) blocks a duplicate charge.
            if (blockingAttempt(owner, productId)) return 'pending';
            captureEvent('purchase_started', { product });
            let purchased = false;
            try {
                await ensureSalesOpen(task);
                recordPendingAttempt(owner, productId, product === 'subscription' ? 'plan' : 'pack');
                const result = await Purchases.purchasePackage(pkg);
                purchased = true;
                // After an account switch nothing here proves the purchase for the account now signed in.
                if (!task.current() || owner !== getCacheUser()) return 'pending';
                setStore(storeInfo(task.gen, result.customerInfo));
                reconcile(owner, result.customerInfo);
                captureEvent('purchase_finished', { product, outcome: 'succeeded' });
                // A plan is active only once this account's own entitlement names exactly the product bought.
                if (product === 'subscription') {
                    if (!planEntitled(result.customerInfo, productId)) return 'pending';
                    clearPendingAttempt(owner, productId); return 'purchased';
                }
                // A pack needs the store's own transaction for exactly this product; a balance rise alone proves nothing.
                const transaction = result.transaction;
                if (!transactionMatches(transaction?.productIdentifier, productId)
                    || typeof transaction?.transactionIdentifier !== 'string' || transaction.transactionIdentifier === '') return 'pending';
                clearPendingAttempt(owner, productId);
                return 'purchased';
            } catch (err) {
                if (purchased) return 'pending';
                if (isPaymentPending(err)) return 'pending'; // Deferred by the store: the attempt stays until reconciled.
                clearPendingAttempt(owner, productId); // The store definitively did not charge.
                if (task.current()) captureEvent('purchase_finished', { product, outcome: (err as { userCancelled?: boolean }).userCancelled ? 'cancelled' : 'failed' });
                if ((err as { userCancelled?: boolean }).userCancelled) return 'cancelled';
                throw err;
            }
        });
    }, [canRestore, ensureSalesOpen, generationActive, publishActive, refreshGenerationAccess, refreshPublishAccess, beginSessionTask, reconcile]);

    const purchaseStayOffer = useCallback(async (pkg: PurchasesPackage, lease?: NativeLease): Promise<PurchaseResult> => {
        const productId = pkg.product.identifier;
        if (isRetiredGenerationProduct(productId)) throw new Error('billing_not_ready');
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        if (!stayDiscountFor(pkg)) throw new Error('stay_offer_unavailable');
        const product = 'subscription';
        const discount = pkg.product.discounts?.find((item) => item.identifier === 'stay15');
        if (!discount) throw new Error('stay_offer_unavailable');
        return underLease('purchase', lease, async () => {
            let purchased = false;
            try {
                await loadPendingAttempts();
                if (!task.current() || owner !== getCacheUser()) return 'cancelled';
                if (blockingAttempt(owner, productId)) return 'pending';
                const offer = await Purchases.getPromotionalOffer(pkg.product, discount);
                if (!task.current()) return 'cancelled';
                if (!offer) throw new Error('stay_offer_ineligible');
                captureEvent('purchase_started', { product });
                await ensureSalesOpen(task);
                recordPendingAttempt(owner, productId, 'plan');
                const { customerInfo } = await Purchases.purchaseDiscountedPackage(pkg, offer);
                purchased = true;
                if (!task.current() || owner !== getCacheUser()) return 'pending';
                setStore(storeInfo(task.gen, customerInfo));
                reconcile(owner, customerInfo);
                captureEvent('purchase_finished', { product, outcome: 'succeeded' });
                if (!planEntitled(customerInfo, productId)) return 'pending';
                clearPendingAttempt(owner, productId); return 'purchased';
            } catch (err) {
                if (purchased || isPaymentPending(err)) return 'pending';
                clearPendingAttempt(owner, productId);
                if (task.current()) captureEvent('purchase_finished', { product, outcome: (err as { userCancelled?: boolean }).userCancelled ? 'cancelled' : 'failed' });
                if ((err as { userCancelled?: boolean }).userCancelled) return 'cancelled';
                throw err;
            }
        });
    }, [canRestore, ensureSalesOpen, beginSessionTask, reconcile]);

    const restore = useCallback(async (lease?: NativeLease, required?: EntitlementKey): Promise<RestoreVerdict> => {
        const task = beginSessionTask();
        const owner = getCacheUser();
        if (!owner || !canRestore || bound.current?.gen !== task.gen) throw new Error('billing_not_ready');
        return underLease('restore', lease, async () => {
            const info = await Purchases.restorePurchases();
            // A restore that lands after an account switch proves nothing about the account now signed in.
            if (!task.current() || bound.current?.gen !== task.gen || owner !== getCacheUser()) return 'unverified';
            setStore(storeInfo(task.gen, info));
            reconcile(owner, info);
            // A definitive answer for this account settles what it was waiting on.
            if (restoreVerdict(info) !== 'unverified') { await loadPendingAttempts(); if (owner === getCacheUser()) clearPendingForOwner(owner); }
            return restoreVerdict(info, required);
        });
    }, [canRestore, beginSessionTask, reconcile]);

    // RevenueCat's dashboard Paywall performs StoreKit itself and returns the same trusted SDK CustomerInfo that
    // purchasePackage/restorePurchases return. It is applied only for the operation that started that sheet, while that
    // operation's account, session, purchase epoch and store binding are all still current.
    const applyCustomerInfo = useCallback((info: CustomerInfo, origin: PurchaseOrigin | null | undefined) => {
        const task = beginSessionTask();
        if (!origin || !task.current() || bound.current?.gen !== task.gen) return false;
        if (origin.gen !== task.gen || origin.owner !== getCacheUser() || origin.epoch !== currentEpoch()) return false;
        setStore(storeInfo(task.gen, info));
        reconcile(origin.owner, info);
        return true;
    }, [beginSessionTask, reconcile]);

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
            publishActive: publishEntitled, publishAccessResolved, publishSource, publishPeriodEnd,
            generationActive: generationEntitled, generationAccessResolved: serverGenerationResolved, generationSource, generationPeriodEnd,
            generationPurchaseReady, paidAccess, accessResolved: paidAccessResolved, activeProductIds, managementURL, debug,
            purchase, purchaseStayOffer, restore, applyCustomerInfo, refreshGenerationAccess, refreshAccess, retryOfferings }),
        [status, offerings, canPurchase, canRestore, salesOpen, refreshSales, publishEntitled, publishAccessResolved, publishSource, publishPeriodEnd,
            generationEntitled, serverGenerationResolved, generationSource, generationPeriodEnd, generationPurchaseReady, paidAccess, paidAccessResolved,
            activeProductIds, managementURL, debug, purchase, purchaseStayOffer, restore, applyCustomerInfo, refreshGenerationAccess, refreshAccess, retryOfferings],
    );
    return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}
