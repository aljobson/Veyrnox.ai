import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { createPressStore, type PressStorage, type PressStore } from './shared';

// Unresolved presses and their outcomes, per account. SecureStore, not the user documents: sign-out wipes those, and a
// press whose outcome is unknown must outlive a session that ended. It holds random ids and times, never text or a price.
export interface SecretStore { getItem(key: string): string | null; setItem(key: string, value: string): void }
// A locked phone must not make a press unreadable: the default would. Never moved to another device.
const READABLE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const keychain: SecretStore = { getItem: key => SecureStore.getItem(key, READABLE), setItem: (key, value) => SecureStore.setItem(key, value, READABLE) };
// The last good read or write of each slot. A read that fails says nothing, so it is never taken for "no press".
const mirrors = new WeakMap<SecretStore, Map<string, string | null>>();
const mirrorOf = (secrets: SecretStore) => {
    const mirror = mirrors.get(secrets) ?? new Map<string, string | null>();
    mirrors.set(secrets, mirror);
    return mirror;
};
const PRESS = 'veyrnox_music_video_press_v1:', OUTCOME = 'veyrnox_music_video_outcome_v1:';
// What the shared store accepts as a press. It skips anything else in silence, which would read as "no press".
const isPress = (id: string, text: unknown): boolean => {
    try {
        const p = JSON.parse(text as string);
        return p.quoteId === id && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) && typeof p.key === 'string' && /^[A-Za-z0-9._-]{8,128}$/.test(p.key) && Number.isFinite(p.at);
    } catch { return false; }
};
const isBought = (outcome: string | undefined): boolean => { try { return Boolean(JSON.parse(outcome ?? 'null')?.requestId); } catch { return false; } };
// A keychain item is meant for about 2 KB. A press is never dropped to make room; the oldest outcomes are.
const MOST_OUTCOMES = 8;
export const videoPressSlots = (owner: string): readonly [string, string] => [`veyrnox.musicVideo.press.v1.${owner}`, `veyrnox.musicVideo.outcome.v1.${owner}`];

export function createVideoPressStorage(owner: string, secrets: SecretStore = keychain): PressStorage {
    const [pressSlot, outcomeSlot] = videoPressSlots(owner);
    const slotOf = (name: string) => name.startsWith(`${PRESS}${owner}:`) ? pressSlot : name.startsWith(`${OUTCOME}${owner}:`) ? outcomeSlot : null;
    const prefixOf = (slot: string) => `${slot === pressSlot ? PRESS : OUTCOME}${owner}:`;
    const mirror = mirrorOf(secrets);
    const read = (slot: string): Record<string, string> => {
        let raw: string | null;
        try { raw = secrets.getItem(slot); mirror.set(slot, raw); }
        catch (error) { if (!mirror.has(slot)) throw error; raw = mirror.get(slot)!; }
        if (!raw) return {};
        try {
            const value: unknown = JSON.parse(raw);
            if (value && typeof value === 'object' && !Array.isArray(value)) {
                const entries = value as Record<string, string>;
                if (slot !== pressSlot) return entries;
                const damaged = Object.keys(entries).filter(id => !isPress(id, entries[id]));
                if (!damaged.length) return entries;
                // Known to be bought: it is settled, whatever is left of it. A refusal proves nothing, the quote may have been pressed again.
                const outcomes = read(outcomeSlot);
                if (damaged.every(id => isBought(outcomes[id]))) return Object.fromEntries(Object.entries(entries).filter(([id]) => !damaged.includes(id)));
            }
        } catch { /* unreadable, below */ }
        // Presses that cannot be read must not be written over. Outcomes can: they only save a look-up.
        if (slot === pressSlot) throw new Error('press_slot_unreadable');
        return {};
    };
    const save = (slot: string, value: Record<string, string>) => { const text = JSON.stringify(value); secrets.setItem(slot, text); mirror.set(slot, text); };
    const names = () => [pressSlot, outcomeSlot].flatMap(slot => Object.keys(read(slot)).map(id => prefixOf(slot) + id));
    return {
        get length() { return names().length; },
        key: i => names()[i] ?? null,
        getItem(name) {
            const slot = slotOf(name);
            return slot ? read(slot)[name.slice(prefixOf(slot).length)] ?? null : null;
        },
        setItem(name, value) {
            const slot = slotOf(name);
            if (!slot) return;
            const id = name.slice(prefixOf(slot).length);
            const { [id]: _old, ...others } = read(slot);
            const entries = Object.entries(others);
            // What was not bought goes first: forgetting what was bought could offer it again.
            const kept = slot === outcomeSlot ? [...entries.filter(([, text]) => !isBought(text)), ...entries.filter(([, text]) => isBought(text))].slice(-(MOST_OUTCOMES - 1)) : entries;
            save(slot, Object.fromEntries([...kept, [id, value]]));
        },
        removeItem(name) {
            const slot = slotOf(name);
            if (!slot) return;
            const { [name.slice(prefixOf(slot).length)]: _gone, ...others } = read(slot);
            save(slot, others);
        },
    };
}

/** `unreadable`: whether a press is unresolved cannot be known now, so nothing may be bought. */
export type VideoPressStore = PressStore & { unreadable(): boolean };
/** The shared store, with a key from expo-crypto: Hermes does not promise crypto.randomUUID. */
export function videoPressStore(owner: string, secrets?: SecretStore): VideoPressStore {
    const storage = createVideoPressStorage(owner, secrets);
    const store = createPressStore(storage, owner);
    const unreadable = () => { try { void storage.length; return false; } catch { return true; } };
    return { ...store, unreadable, start: quote => ({ quoteId: quote.quote_id, expires: quote.expires_at ?? null, key: `mvp-${randomUUID()}`, at: Date.now(), state: 'sending' }) };
}

/** Account deletion: nothing is left to look up. */
export async function forgetVideoPresses(owner: string): Promise<void> {
    await Promise.all(videoPressSlots(owner).map(slot => SecureStore.deleteItemAsync(slot).catch(() => undefined)));
}
