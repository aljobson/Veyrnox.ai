'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getSession } from '../../../lib/authClient.js';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { aiEditErrorKey, aiEditKeyFor, fetchAiEditQuote, recoverAiEdit, runAiEdit, timelineTooLarge } from '../../_lib/editorAiEditClient.mjs';
import { Button } from '../Button';

const PENDING_STORE = 'veyrnox:editor-ai-edit-pending';
const POLL_MS = 5000;
const store = {
    read() { try { return JSON.parse(sessionStorage.getItem(PENDING_STORE) || 'null'); } catch { return null; } },
    write(value) { try { value ? sessionStorage.setItem(PENDING_STORE, JSON.stringify(value)) : sessionStorage.removeItem(PENDING_STORE); } catch { /* storage may be blocked */ } },
};

// The paid route (10 credits at the time of writing; the price shown always comes from the server). The Credits are taken when the
// request is accepted and returned if it fails, so one request goes out per key: an unclear outcome is read back, never re-sent as new.
export function AgentAiAsk({ tl, instruction, disabled, onPlan }) {
    const { t } = useI18n();
    const [quote, setQuote] = useState(null);
    const [state, setState] = useState('idle'); // idle | sending | pending | error
    const [message, setMessage] = useState('');
    const [refunded, setRefunded] = useState(false);
    const live = useRef(true), busy = useRef(false), keyRef = useRef(null), captured = useRef(null), latest = useRef(tl);
    useEffect(() => { latest.current = tl; }, [tl]);

    useEffect(() => {
        live.current = true;
        const owner = getSession()?.user?.id;
        if (owner) {
            void fetchAiEditQuote(gatewayFetch).then(value => { if (live.current && getSession()?.user?.id === owner) setQuote(value); });
            const waiting = store.read();
            if (waiting?.owner === owner && typeof waiting.key === 'string') { keyRef.current = { key: waiting.key, signature: null }; setState('pending'); }
        }
        return () => { live.current = false; };
    }, []);

    const settle = (next, key = null) => { setState(next); if (next !== 'pending' && next !== 'sending') store.write(null); if (key !== undefined && next === 'error') keyRef.current = key; };
    const receive = result => {
        if (!live.current) return;
        if (result.status === 'completed' && result.plan) {
            notifyBalanceChanged(); settle('idle', null); setMessage(''); setRefunded(false);
            onPlan(result.plan, captured.current || latest.current); return;
        }
        if (result.status === 'failed' && result.refunded) { notifyBalanceChanged(); setRefunded(true); setMessage(t('app.editor.agent.ai.failed')); settle('error', null); return; }
        setMessage(t(result.status === 'failed' ? 'app.editor.agent.ai.failed' : 'app.editor.agent.ai.pending')); setState('pending');
    };
    const failed = error => {
        if (!live.current) return;
        const unresolved = ['outcome_pending', 'refund_pending'].includes(error?.code);
        if (error?.code === 'price_changed' && Number.isSafeInteger(error.body?.credits) && error.body.credits > 0) setQuote(q => ({ ...q, credits: error.body.credits }));
        setRefunded(error?.body?.refunded === true); setMessage(t(aiEditErrorKey(error)));
        if (error?.body?.refunded === true) notifyBalanceChanged();
        if (unresolved) setState('pending'); else settle('error', null);
    };
    const send = async () => {
        const text = instruction.trim();
        if (busy.current || !text || !quote) return;
        if (timelineTooLarge(tl)) { setRefunded(false); setMessage(t('app.editor.agent.ai.tooLarge')); setState('error'); return; }
        busy.current = true; captured.current = tl; setMessage(''); setRefunded(false);
        keyRef.current = aiEditKeyFor(keyRef.current, text, tl, makeIdempotencyKey);
        store.write({ owner: getSession()?.user?.id, key: keyRef.current.key }); setState('sending');
        try { receive(await runAiEdit(gatewayFetch, { instruction: text, timeline: tl, key: keyRef.current.key, expectedCredits: quote.credits })); }
        catch (error) { failed(error); }
        finally { busy.current = false; }
    };
    const check = async () => {
        if (busy.current || !keyRef.current) return;
        busy.current = true;
        try { receive(await recoverAiEdit(gatewayFetch, keyRef.current.key)); }
        catch (error) { if (error?.status === 410 || error?.status === 404) failed(error); }
        finally { busy.current = false; }
    };
    useEffect(() => {
        if (state !== 'pending') return undefined;
        const timer = setInterval(() => void check(), POLL_MS);
        return () => clearInterval(timer);
    }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!quote) return null;
    const price = t('app.editor.agent.ai.price', { n: quote.credits });
    const working = state === 'sending' || state === 'pending';
    return <div className="space-y-2 border-t border-vx-border pt-3" data-testid="editor-ai-edit">
        <p className="text-[11px] text-vx-fg-muted">{t('app.editor.agent.ai.privacy')}</p>
        {working
            ? <p role="status" className="text-xs font-bold">{t(state === 'sending' ? 'app.editor.agent.ai.sending' : 'app.editor.agent.ai.pending')}</p>
            : <Button size="sm" variant="secondary" disabled={disabled || !instruction.trim()} onClick={() => void send()}>{t('app.editor.agent.ai.ask', { price })}</Button>}
        {state === 'pending' && <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => void check()}>{t('app.editor.agent.ai.checkStatus')}</Button>
            <Button size="sm" variant="secondary" disabled={!instruction.trim()} onClick={() => void send()}>{t('app.editor.agent.ai.retry', { price })}</Button>
        </div>}
        {!!message && <p role="alert" className="text-xs">{message}</p>}
        {refunded && <p role="status" className="text-xs">{t('app.editor.agent.ai.notCharged')}</p>}
    </div>;
}
