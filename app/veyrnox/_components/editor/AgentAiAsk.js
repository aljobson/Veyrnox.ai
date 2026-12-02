'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getSession, onSessionChange } from '../../../lib/authClient.js';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { aiEditDigest, aiEditErrorKey, aiEditKeyFor, fetchAiEditQuote, pendingAiEditFor, recoverAiEdit, runAiEdit, timelineTooLarge, updatePendingAiEdits } from '../../_lib/editorAiEditClient.mjs';
import { Button } from '../Button';

const PENDING_STORE = 'veyrnox:editor-ai-edit-pending';
const POLL_MS = 5000;
const readPendingStore = () => { try { return JSON.parse(sessionStorage.getItem(PENDING_STORE) || 'null'); } catch { return null; } };
const store = {
    read(owner) { return pendingAiEditFor(readPendingStore(), owner); },
    write(owner, value) {
        try {
            const next = updatePendingAiEdits(readPendingStore(), owner, value);
            next ? sessionStorage.setItem(PENDING_STORE, JSON.stringify(next)) : sessionStorage.removeItem(PENDING_STORE);
            const saved = store.read(owner);
            return value ? saved?.key === value.key : saved === null;
        } catch { return false; } // storage blocked: the caller must not send a paid request it cannot recover
    },
};

// The paid route (the price shown always comes from the server). Credits are taken when the request is accepted and returned if it
// fails, so one request goes out per key. An unclear outcome is only ever READ back by key: there is no second send while one is
// unresolved. The key, the instruction and a fingerprint of the timeline are kept for the tab, so a reload can still collect the
// result, and a result is applied only to the same timeline it was asked about. onPlan returns true once the parent has taken the plan.
export function AgentAiAsk({ tl, instruction, disabled, onPlan }) {
    const { t } = useI18n();
    const [owner, setOwner] = useState(() => getSession()?.user?.id ?? null);
    const [quote, setQuote] = useState(null);
    const [state, setState] = useState('idle'); // idle | sending | pending | stale | error
    const [message, setMessage] = useState('');
    const [refunded, setRefunded] = useState(false);
    const live = useRef(true), busy = useRef(false), keyRef = useRef(null), asked = useRef(null), latest = useRef(tl);
    const liveOwner = useRef(getSession()?.user?.id ?? null), epoch = useRef(0);
    useEffect(() => { latest.current = tl; }, [tl]);
    useEffect(() => {
        live.current = true;
        const updateOwner = session => {
            liveOwner.current = session?.user?.id ?? null;
            epoch.current += 1; // invalidate paid reads or writes before React commits the owner change
            setOwner(liveOwner.current);
        };
        const off = onSessionChange(updateOwner);
        updateOwner(getSession());
        return () => { live.current = false; epoch.current += 1; off(); };
    }, []);

    // Everything here belongs to one signed-in account: a different or missing account starts clean.
    useEffect(() => {
        const ownerEpoch = ++epoch.current;
        liveOwner.current = owner;
        keyRef.current = null; asked.current = null; busy.current = false;
        setQuote(null); setState('idle'); setMessage(''); setRefunded(false);
        if (!owner) return undefined;
        let current = true;
        void fetchAiEditQuote(gatewayFetch).then(value => { if (current && live.current && epoch.current === ownerEpoch) setQuote(value); });
        const waiting = store.read(owner);
        if (waiting?.owner === owner && typeof waiting.key === 'string' && typeof waiting.instruction === 'string') {
            keyRef.current = { key: waiting.key, signature: null }; asked.current = { instruction: waiting.instruction, digest: waiting.digest, timeline: null };
            setState('pending');
        }
        return () => { current = false; };
    }, [owner]);

    const done = (next, error = false) => { keyRef.current = null; asked.current = null; store.write(owner, null); setState(next); if (!error) setMessage(''); };
    const receive = async (result, requestEpoch) => {
        if (!live.current || epoch.current !== requestEpoch) return;
        if (result.status === 'completed' && result.plan) {
            const request = asked.current;
            const same = request?.timeline ? request.timeline === latest.current : !!request && request.digest === await aiEditDigest(latest.current);
            if (!live.current || epoch.current !== requestEpoch) return;
            if (!same) { setMessage(t('app.editor.agent.ai.changed')); setState('stale'); return; }
            if (onPlan(result.plan, request.timeline || latest.current, request.instruction)) { notifyBalanceChanged(); done('idle'); setRefunded(false); }
            else { setMessage(t('app.editor.agent.ai.unusable')); setState('stale'); }
            return;
        }
        if (result.status === 'failed' && result.refunded) { notifyBalanceChanged(); setRefunded(true); setMessage(t('app.editor.agent.ai.failed')); done('error', true); return; }
        setMessage(t(result.status === 'failed' ? 'app.editor.agent.ai.failed' : 'app.editor.agent.ai.pending')); setState('pending');
    };
    const failed = error => {
        if (!live.current) return;
        const unresolved = ['outcome_pending', 'refund_pending'].includes(error?.code);
        if (error?.code === 'price_changed' && Number.isSafeInteger(error.body?.credits) && error.body.credits > 0) setQuote(q => ({ ...q, credits: error.body.credits }));
        setRefunded(error?.body?.refunded === true); setMessage(t(aiEditErrorKey(error)));
        if (error?.body?.refunded === true) notifyBalanceChanged();
        if (unresolved) setState('pending'); else done('error', true);
    };
    const send = async () => {
        const text = instruction.trim();
        if (busy.current || !owner || liveOwner.current !== owner || !text || !quote || state === 'pending' || state === 'stale' || state === 'sending') return;
        if (timelineTooLarge(tl)) { setRefunded(false); setMessage(t('app.editor.agent.ai.tooLarge')); setState('error'); return; }
        const requestEpoch = epoch.current;
        busy.current = true; setMessage(''); setRefunded(false);
        keyRef.current = aiEditKeyFor(keyRef.current, text, tl, makeIdempotencyKey);
        asked.current = { instruction: text, timeline: tl, digest: null };
        setState('sending');
        try {
            asked.current.digest = await aiEditDigest(tl);
            if (!live.current || epoch.current !== requestEpoch) return;
            // A paid request goes out only if its key is saved first; otherwise a reload could lose it and a retry could charge again.
            if (!store.write(owner, { key: keyRef.current.key, instruction: text, digest: asked.current.digest })) {
                keyRef.current = null; asked.current = null;
                setMessage(t('app.editor.agent.ai.storage')); setState('error');
                return;
            }
            const result = await runAiEdit(gatewayFetch, { instruction: text, timeline: tl, key: keyRef.current.key, expectedCredits: quote.credits });
            if (live.current && epoch.current === requestEpoch) await receive(result, requestEpoch);
        } catch (error) { if (live.current && epoch.current === requestEpoch) failed(error); }
        finally { if (epoch.current === requestEpoch) busy.current = false; }
    };
    const check = async () => {
        if (busy.current || !owner || liveOwner.current !== owner || !keyRef.current) return;
        const requestEpoch = epoch.current;
        busy.current = true;
        try {
            const result = await recoverAiEdit(gatewayFetch, keyRef.current.key);
            if (live.current && epoch.current === requestEpoch) await receive(result, requestEpoch);
        }
        catch (error) { if (live.current && epoch.current === requestEpoch && error?.status === 410) failed(error); /* 404 and network errors: keep waiting */ }
        finally { if (epoch.current === requestEpoch) busy.current = false; }
    };
    useEffect(() => {
        if (state !== 'pending') return undefined;
        const timer = setInterval(() => void check(), POLL_MS);
        return () => clearInterval(timer);
    }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!owner || !quote) return null;
    const price = t('app.editor.agent.ai.price', { n: quote.credits });
    const working = state === 'sending' || state === 'pending' || state === 'stale';
    return <div className="space-y-2 border-t border-vx-border pt-3" data-testid="editor-ai-edit">
        <p className="text-[11px] text-vx-fg-muted">{t('app.editor.agent.ai.privacy')}</p>
        {state === 'sending' || state === 'pending'
            ? <p role="status" className="text-xs font-bold">{t(state === 'sending' ? 'app.editor.agent.ai.sending' : 'app.editor.agent.ai.pending')}</p>
            : !working && <Button size="sm" variant="secondary" disabled={disabled || !instruction.trim()} onClick={() => void send()}>{t('app.editor.agent.ai.ask', { price })}</Button>}
        {(state === 'pending' || state === 'stale') && <Button size="sm" variant="secondary" onClick={() => void check()}>{t('app.editor.agent.ai.checkStatus')}</Button>}
        {!!message && <p role="alert" className="text-xs">{message}</p>}
        {refunded && <p role="status" className="text-xs">{t('app.editor.agent.ai.notCharged')}</p>}
    </div>;
}
