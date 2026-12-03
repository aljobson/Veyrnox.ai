/**
 * CRUN chat adapter (ADR-0385): OpenAI-compatible streaming completions, Web Crypto and fetch only. The target URL is a
 * constant. CRUN documents no "do not store or train" setting, so nothing here claims one.
 *
 * Errors are the same typed codes as the OpenRouter adapter, never the vendor's message.
 */

import { ChatProviderError, codeFor, readChatStream } from './openrouterChat.js';

export const CRUN_CHAT_URL = 'https://api.crun.ai/api/v1/chat/completions';
const EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high']);
const MODEL_RE = /^[a-z0-9][a-z0-9.-]{0,100}$/;

/**
 * Stream a reply. Yields `{ delta: string }` for each piece of text.
 *
 * @param {{apiKey:string, model:string, messages:{role:string,content:string}[], maxTokens:number, reasoningEffort?:string|null,
 *          signal?:AbortSignal, fetchImpl?:typeof fetch}} args
 */
export async function* streamCrunChat({ apiKey, model, messages, maxTokens, reasoningEffort = null, signal, fetchImpl = fetch }) {
    if (typeof apiKey !== 'string' || !apiKey) throw new ChatProviderError('provider_not_configured');
    if (typeof model !== 'string' || !MODEL_RE.test(model)) throw new ChatProviderError('provider_model_unmapped');
    let res;
    try {
        res = await fetchImpl(CRUN_CHAT_URL, {
            method: 'POST',
            redirect: 'manual',
            signal,
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            // reasoning_effort is not in CRUN's chat schema; it is passed to the model "when supported". Probed before switch-on.
            body: JSON.stringify({
                model, messages, max_tokens: maxTokens, stream: true,
                ...(typeof reasoningEffort === 'string' && EFFORTS.has(reasoningEffort) ? { reasoning_effort: reasoningEffort } : {}),
            }),
        });
    } catch (err) {
        if (signal && signal.aborted) throw err;
        throw new ChatProviderError('provider_unavailable');
    }
    if (!res.ok || !res.body) throw new ChatProviderError(codeFor(res.status));
    // CRUN documents [DONE] as the end. A close without it is a cut-off reply, which is refunded.
    yield* readChatStream(res, signal, { requireDone: true });
}
