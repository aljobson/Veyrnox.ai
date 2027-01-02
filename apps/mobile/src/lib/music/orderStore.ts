import * as SecureStore from 'expo-secure-store';
import { Directory, Paths } from 'expo-file-system';
import { ApiError } from '../api';
import { createFileStorage } from '../appCache';
import type { MusicProviderContract } from './types';

/** A paid press whose answer nobody has seen yet. `repeated`: it was sent more than once. */
export type KeptOrder = Readonly<{ quoteId: string; credits: number; at: number; contract?: MusicProviderContract; repeated?: true }>;
type Orders = Readonly<Record<string, KeptOrder>>;

// SecureStore, not the user documents: signing out wipes those, and forgetting an unanswered press could sell the song twice.
// It holds ids, prices and times. A locked phone must not make them unreadable, and they never move to another phone.
const READABLE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const itemOf = (owner: string) => `veyrnox.musicOrder.v1.${owner}`;
/** Nothing is sent after this error: a press that is not kept could be charged twice. */
const notKept = () => new ApiError(0, 'order_not_kept');

function read(owner: string): Orders {
    let raw: string | null;
    try { raw = SecureStore.getItem(itemOf(owner), READABLE); } catch { throw notKept(); }
    try { return JSON.parse(raw ?? '{}') as Orders; } catch { return {}; }
}
function write(owner: string, orders: Orders) {
    try { SecureStore.setItem(itemOf(owner), JSON.stringify(orders), READABLE); } catch { throw notKept(); }
}

// What was ordered is the person's own words. They are only shown, so losing them stops nothing, and signing out removes them.
// Written at once, so no late write can bring them back after that.
const words = () => createFileStorage(() => new Directory(Paths.document, 'veyrnox-user-docs'), { synchronousWrites: true });
const wordsOf = (owner: string, slot: string) => `music-order.${owner}.${slot}`;

/** The order waiting in a slot, or null. Throws when this phone cannot tell. */
export const readOrder = (owner: string, slot: string): KeptOrder | null => read(owner)[slot] ?? null;

export async function readOrderInput<I>(owner: string, slot: string, quoteId: string): Promise<I | null> {
    try {
        const value = JSON.parse(await words().get(wordsOf(owner, slot)) ?? 'null');
        return value?.owner === owner && value.quoteId === quoteId ? value.input as I : null;
    } catch { return null; }
}

/** Throws when the order could not be kept. */
export function keepOrder(owner: string, slot: string, order: KeptOrder, input: unknown) {
    write(owner, { ...read(owner), [slot]: order });
    if (input) words().set(wordsOf(owner, slot), JSON.stringify({ owner, quoteId: order.quoteId, input })).catch(() => undefined);
}

/** Removes this order and no other. If the phone refuses, it is only offered again, which is never charged twice. */
export function forgetOrder(owner: string, slot: string, quoteId: string) {
    try {
        const { [slot]: kept, ...others } = read(owner);
        if (kept?.quoteId !== quoteId) return;
        write(owner, others);
        words().remove(wordsOf(owner, slot)).catch(() => undefined);
    } catch { /* offered again */ }
}

/** Account deletion: nothing is left to ask about. */
export const forgetOrders = (owner: string) => SecureStore.deleteItemAsync(itemOf(owner)).catch(() => undefined);
