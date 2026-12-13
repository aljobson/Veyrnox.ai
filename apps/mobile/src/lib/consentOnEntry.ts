import { useEffect, useState, type MutableRefObject } from 'react';
import type { ConsentGate } from './aiConsent';
import { consentFirst } from './generationSubmit';

const ENTRY_RETRY_MS = 250;
const ENTRY_RETRY_LIMIT = 40; // about 10 s; Generate still asks after that

type EntryConsentGate = Pick<ConsentGate, 'hasAgreed' | 'ensure'> & Partial<Pick<ConsentGate, 'canAsk'>>;

export async function askConsentOnEntry(
    gate: EntryConsentGate,
    asking: { current: boolean },
    onRefused: (message: string) => void,
): Promise<boolean> {
    if (gate.canAsk?.() === false) return false;
    try { if (await gate.hasAgreed()) return true; } catch { /* The submit gate still decides safely below. */ }
    try { return await consentFirst(gate, asking, onRefused); } catch { return false; }
}

export function useConsentOnEntry(
    gate: EntryConsentGate,
    asking: MutableRefObject<boolean>,
    onRefused: (message: string) => void,
    // The Create tab asks once, when the person first opens it: not while it waits behind Home, and not again for each type.
    enabled = true,
    onStart?: () => void,
): void {
    const [on, setOn] = useState(enabled);
    if (enabled && !on) setOn(true);
    useEffect(() => {
        if (!on) return;
        onStart?.();
        let mounted = true;
        let tries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        // A cold deep link can open Create before sign-in or the sheet host is ready: check again until it is.
        const run = () => {
            if (!mounted) return;
            if (gate.canAsk?.() === false && tries++ < ENTRY_RETRY_LIMIT) {
                timer = setTimeout(run, ENTRY_RETRY_MS);
                return;
            }
            void askConsentOnEntry(gate, asking, message => { if (mounted) onRefused(message); });
        };
        run();
        return () => { mounted = false; if (timer) clearTimeout(timer); };
    }, [gate, asking, onRefused, on, onStart]);
}
