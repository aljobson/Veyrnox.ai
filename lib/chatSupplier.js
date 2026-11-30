/**
 * Which supplier answers a chat turn (ADR-0385). CRUN first for the models it lists, OpenRouter if CRUN gives no text.
 * Off unless APP_RUNTIME_FLAGS has "chatCrun": true and the Worker has CRUN_API_KEY. The price, the debit and the refund
 * do not change: model_catalog keeps the OpenRouter cost, the dearer of the two, so the margin floor covers both.
 */

import { appRuntimeFlag } from './appRuntime.js';
import { ChatProviderError } from '../packages/adapters/openrouterChat.js';

// Catalog slug -> CRUN model id. A model not listed here stays on OpenRouter.
const CRUN_MODELS = new Map([
    ['anthropic/claude-opus-5.5', 'claude-opus-5-5'],
    ['anthropic/claude-sonnet-5.5', 'claude-sonnet-5-5'],
    ['openai/gpt-6.1-sol', 'gpt-6.1-sol'],
    ['openai/gpt-6-luna', 'gpt-6-luna'],
    ['google/gemini-3.8-flash', 'gemini-3.8-flash'],
    ['deepseek/deepseek-v4.1-flash', 'deepseek-v4.1-flash'],
]);

// How long CRUN has to send its first text. It comes out of the turn's ceiling (turnCeilingMs, about 150 s for these rows),
// which leaves OpenRouter the rest. Thinking text does not count: only reply text does.
export const CRUN_FIRST_TEXT_MS = 25_000;

/**
 * The CRUN key and model for this turn, or null to use OpenRouter. Thinking, images, Deep research and the OpenRouter
 * web plugin stay on OpenRouter. Our own capped search is only text in the prompt, so it may go to CRUN.
 *
 * @returns {{apiKey:string, model:string}|null}
 */
export function crunChatRoute({ env, model, options, hasImages, pluginWeb }) {
    if (!appRuntimeFlag('chatCrun', env) || !env.CRUN_API_KEY) return null;
    if (options.thinking || options.research || hasImages || pluginWeb) return null;
    const crunModel = CRUN_MODELS.get(model.provider_endpoint);
    return crunModel ? { apiKey: env.CRUN_API_KEY, model: crunModel } : null;
}

/**
 * The first supplier's reply, or the second's when the first gives no text: it refused, ended empty, or took longer than
 * firstTextMs. Once any text has gone out there is no second call, and a failure is passed on as it is. A Stop by the
 * user (signal) never starts the second call.
 *
 * @param {{primary:(signal:AbortSignal)=>AsyncIterable<object>, fallback:(signal?:AbortSignal)=>AsyncIterable<object>,
 *          signal?:AbortSignal, firstTextMs?:number, onFallback?:(code:string)=>void}} args
 */
export async function* withFallback({ primary, fallback, signal, firstTextMs = CRUN_FIRST_TEXT_MS, onFallback }) {
    const first = new AbortController();
    const abortFirst = () => first.abort(signal.reason);
    if (signal && signal.aborted) abortFirst();
    else if (signal) signal.addEventListener('abort', abortFirst, { once: true });
    const timer = setTimeout(() => first.abort(new DOMException('No text in time', 'TimeoutError')), firstTextMs);
    let sent = false;
    let reason = 'empty_completion';
    try {
        for await (const piece of primary(first.signal)) {
            if (piece.delta && !sent) { sent = true; clearTimeout(timer); }
            yield piece;
        }
    } catch (err) {
        if (sent || (signal && signal.aborted)) throw err;
        reason = first.signal.aborted ? 'provider_timeout' : err instanceof ChatProviderError ? err.code : 'provider_unavailable';
    } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abortFirst);
    }
    if (sent || (signal && signal.aborted)) return;
    if (onFallback) onFallback(reason);
    yield* fallback(signal);
}
