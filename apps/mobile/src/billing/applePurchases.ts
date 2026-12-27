import { requireOptionalNativeModule } from 'expo';

/** The App Store's own list, on this phone, of payments for one product: finished ones included. */
export interface ListedPurchases {
    readonly ids: readonly string[];
    readonly unfinished: readonly string[];
}
interface StoreTransactions { purchases(productId: string): Promise<ListedPurchases> }

// The list is read on the phone. It is bounded so that a store that does not answer never holds up a purchase.
const READ_LIMIT_MS = 3_000;

/** Throws when the list cannot be read, or would not include finished payments (before iOS 18, or an older app build). */
export async function applePurchases(productId: string): Promise<ListedPurchases> {
    const native = requireOptionalNativeModule<StoreTransactions>('VeyrnoxStoreTransactions');
    if (!native) throw new Error('store_transactions_unavailable');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('store_transactions_timeout')), READ_LIMIT_MS); });
    try {
        return await Promise.race([native.purchases(productId), limit]);
    } finally { clearTimeout(timer); }
}
