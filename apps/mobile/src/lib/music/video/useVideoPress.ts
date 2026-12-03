import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { onPressChange, pressVideo, resolvePress, type PressResult, type SavedPress } from './shared';
import { markDraftBought } from './drafts';
import { videoPressStore } from './pressStorage';
import { refreshBalance, type VideoAccount } from './useVideoAccount';
import type { VideoError, VideoQuote } from './types';

export interface PressNotice { readonly kind: 'bought' | 'notBought' | 'gone'; readonly requestId?: string | null }
/**
 * Pressing, and the presses of this account whose outcome is unknown (`pending`) or still on its way (`sending`).
 * `notice` says what became of a press this screen was not waiting for. `onAccepted(requestId)` runs once the press is
 * known to have been bought, when this screen is the one in front; it returns true when the screen stays. Behind another
 * screen it may not navigate, so it shows a notice instead.
 */
export function useVideoPress({ account, gateway, api }: VideoAccount, onAccepted: (requestId: string) => boolean | void) {
    const store = useMemo(() => videoPressStore(account), [account]);
    const [saved, setSaved] = useState<{ pending: SavedPress[]; sending: SavedPress[] }>(() => {
        const all = store.all();
        return { pending: all.filter(p => !store.isSending(p)), sending: all.filter(store.isSending) };
    });
    const [unreadable, setUnreadable] = useState(() => store.unreadable());
    const focused = useRef(false);
    useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; }; }, []));
    const [acting, setActing] = useState<{ quoteId: string; press: SavedPress | null } | null>(null);
    const [error, setError] = useState<VideoError | null>(null);
    const [missing, setMissing] = useState(false);
    const [notice, setNotice] = useState<PressNotice | null>(null);
    const alive = useRef(true);
    const running = useRef<string | null>(null);
    const accepted = useRef(onAccepted);
    useEffect(() => { accepted.current = onAccepted; });
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let known: SavedPress[] = [];
        alive.current = true;
        const refresh = () => {
            const unread = store.unreadable();
            setUnreadable(unread);
            // What cannot be read says nothing of a press that was there.
            if (unread) return;
            const all = store.all();
            const sending = all.filter(store.isSending);
            for (const gone of known.filter(p => p.quoteId !== running.current && !all.some(x => x.key === p.key))) {
                const requestId = store.bought(gone.quoteId);
                // Only a saved outcome says that a press was not bought.
                if (!requestId && !store.outcome(gone.quoteId)) continue;
                setNotice({ kind: requestId ? 'bought' : 'notBought', requestId });
                refreshBalance(api, account);
            }
            known = all;
            setSaved({ pending: all.filter(press => !sending.includes(press)), sending });
            clearTimeout(timer);
            if (sending.length) timer = setTimeout(refresh, Math.max(1000, Math.min(...sending.map(store.settlesIn)) + 100));
        };
        refresh();
        const stop = onPressChange(refresh);
        const sub = AppState.addEventListener('change', value => { if (value === 'active') refresh(); });
        return () => { alive.current = false; stop(); sub.remove(); clearTimeout(timer); };
    }, [store, api, account]);

    const run = useCallback(async (quoteId: string, press: SavedPress | null, work: () => Promise<PressResult>): Promise<void> => {
        if (running.current) return;
        running.current = quoteId;
        setActing({ quoteId, press }); setError(null); setMissing(false); setNotice(null);
        let result: PressResult;
        try { result = await work(); } finally { running.current = null; }
        if (!['missing', 'busy'].includes(result.kind)) refreshBalance(api, account);
        // Before anything of this screen: the form must know it even when this screen is gone.
        if (result.kind === 'accepted') void markDraftBought(account, result.quoteId, result.requestId);
        if (!alive.current) return;
        // Bought: the button stays shut while the screen changes.
        const behind = result.kind === 'accepted' && !focused.current;
        if (result.kind === 'accepted' && !behind && accepted.current(result.requestId) !== true) return;
        setActing(null);
        setMissing(result.kind === 'missing');
        if (behind && result.kind === 'accepted') setNotice({ kind: 'bought', requestId: result.requestId });
        else if (press && result.kind === 'refused') setNotice({ kind: 'notBought' });
        else if (result.kind === 'gone') setNotice({ kind: 'gone' });
        else setError('error' in result ? result.error ?? null : null);
    }, [api, account]);

    // Read from the store, not from what was drawn: another screen or a lock of the phone may have changed it since.
    const blocked = useCallback((quoteId?: string) => store.unreadable() || store.all().some(p => p.quoteId !== quoteId), [store]);

    return {
        ...saved, acting, unreadable,
        // Another press is unconfirmed or on its way: buying again could buy the same video twice.
        held: unreadable || saved.pending.length + saved.sending.length > 0 && !(acting && !acting.press),
        busy: Boolean(acting), error, missing, notice,
        /** The video bought with this quote, when one was. */
        bought: store.bought,
        /** A refusal made on this phone, before anything was sent. */
        refuse: useCallback((reason: VideoError) => setError(reason), []),
        clearError: useCallback(() => setError(null), []),
        /** No price may be asked for now. */
        isHeld: useCallback(() => blocked(), [blocked]),
        press: useCallback(async (quote: VideoQuote) => {
            if (blocked(quote.quote_id)) {
                const all = store.all();
                setUnreadable(store.unreadable());
                setSaved({ pending: all.filter(p => !store.isSending(p)), sending: all.filter(store.isSending) });
                return;
            }
            await run(quote.quote_id, null, () => pressVideo({ quote, store, gateway }));
        }, [blocked, gateway, run, store]),
        retry: useCallback((press: SavedPress) => run(press.quoteId, press, () => pressVideo({ saved: press, store, gateway })), [gateway, run, store]),
        check: useCallback((press: SavedPress) => run(press.quoteId, press, () => resolvePress({ press, store, gateway })), [gateway, run, store]),
    };
}
export type VideoPress = ReturnType<typeof useVideoPress>;
