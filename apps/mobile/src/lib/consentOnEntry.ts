import { useEffect, type MutableRefObject } from 'react';
import type { ConsentGate } from './aiConsent';
import { consentFirst } from './generationSubmit';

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
): void {
    useEffect(() => {
        let mounted = true;
        void askConsentOnEntry(gate, asking, message => { if (mounted) onRefused(message); });
        return () => { mounted = false; };
    }, [gate, asking, onRefused]);
}
