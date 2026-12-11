import { EDITOR_ENABLED, FULL_EDITOR_ENABLED } from '../../lib/editorFlag';
import { useCallback, useEffect, useState } from 'react';
import type { ApiClient } from '../../lib/api';
import { subscribeCacheUser } from '../../lib/appCache';
import { fetchSpeechQuote, type SpeechQuote } from '../../lib/speechAnalysis';

/** ready: priced; off: this build or the server has Best Cut off; failed: the price check kept failing. */
export type BestCutStatus = 'loading' | 'ready' | 'off' | 'failed';
// A busy server, a dropped connection or the shared read limit must not hide Best Cut for the rest of the session.
const RETRY_DELAYS_MS = [1000, 3000, 8000];

const enabled = () => EDITOR_ENABLED && FULL_EDITOR_ENABLED && process.env.EXPO_PUBLIC_BEST_CUT_ENABLED === 'true';

/** The Best Cut price, or null when Best Cut is off. Throws when the check itself failed. */
export async function fetchBestCutQuote(api: ApiClient, signal?: AbortSignal): Promise<SpeechQuote | null> {
    const value = await fetchSpeechQuote(api, signal, true);
    return value?.source_types?.includes('job') && value.source_types.includes('upload') ? value : null;
}

export function useBestCutAvailability(api: ApiClient) {
    const [quote, setQuote] = useState<SpeechQuote | null>(null);
    const [status, setStatus] = useState<BestCutStatus>(() => enabled() ? 'loading' : 'off');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!enabled()) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const load = (tries: number) => fetchBestCutQuote(api, controller.signal).then(value => {
            if (controller.signal.aborted) return;
            setQuote(value); setStatus(value ? 'ready' : 'off');
        }).catch(() => {
            if (controller.signal.aborted) return;
            if (tries < RETRY_DELAYS_MS.length) timer = setTimeout(() => void load(tries + 1), RETRY_DELAYS_MS[tries]);
            else setStatus('failed');
        });
        void load(0);
        const off = subscribeCacheUser(() => { controller.abort(); clearTimeout(timer); setQuote(null); setStatus('off'); });
        return () => { controller.abort(); clearTimeout(timer); off(); };
    }, [api, attempt]);
    const retry = useCallback(() => { setStatus('loading'); setAttempt(value => value + 1); }, []);
    return { quote, setQuote, status, retry };
}
