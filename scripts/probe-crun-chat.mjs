#!/usr/bin/env node
/**
 * Probe of CRUN chat before the chatCrun switch is turned on (ADR-0385), with the request fields the Worker sends.
 *
 *   read -s "CRUN_API_KEY?Crun key: "; export CRUN_API_KEY
 *   node scripts/probe-crun-chat.mjs           # free: lists the model ids CRUN serves
 *   node scripts/probe-crun-chat.mjs --paid    # PROD KEY, REAL MONEY: under 10 CRUN credits (a few US cents)
 *   unset CRUN_API_KEY
 *
 * The key is read from the environment only and never printed. Compare the CRUN balance before and after a paid run:
 * that is the only record of what was charged, including for the call that is cut off on purpose.
 * It does not touch Veyrnox: no database, no jobs, no ledger.
 */
import { CRUN_CHAT_URL } from '../packages/adapters/crunChat.js';

const MODELS_URL = 'https://api.crun.ai/api/v1/models';
// Each model with its catalog row's reasoning effort (migration 0196).
const EFFORT = { 'claude-opus-5-5': 'low', 'claude-sonnet-5-5': 'low', 'gpt-6.1-sol': 'low', 'gpt-6-luna': 'none', 'gemini-3.8-flash': 'low', 'deepseek-v4.1-flash': 'low' };
const MODELS = Object.keys(EFFORT);

const key = process.env.CRUN_API_KEY;
if (!key) {
    console.error('Set CRUN_API_KEY first (see the header of this file).');
    process.exit(1);
}
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

/** One streamed call. `cut` aborts at the first text, to see whether a disconnected reply is billed. */
async function call(model, maxTokens, prompt, { cut = false } = {}) {
    const ac = new AbortController();
    const res = await fetch(CRUN_CHAT_URL, {
        method: 'POST', redirect: 'manual', headers, signal: AbortSignal.any([ac.signal, AbortSignal.timeout(60_000)]),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens, stream: true, reasoning_effort: EFFORT[model] }),
    });
    if (!res.ok) return { status: res.status, error: (await res.text()).slice(0, 200) };
    let buf = '', text = '', usage = null, done = false;
    const dec = new TextDecoder();
    try {
        for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim();
                if (data === '[DONE]') { done = true; continue; }
                try {
                    const json = JSON.parse(data);
                    text += json.choices?.[0]?.delta?.content || '';
                    usage = json.usage || usage;
                } catch { /* a partial frame */ }
            }
            if (cut && text) { ac.abort(); break; }
        }
    } catch (err) {
        if (!cut) return { status: res.status, error: err.name };
    }
    return { status: res.status, chars: text.length, done, cut, usage };
}

const listed = await fetch(MODELS_URL, { headers, signal: AbortSignal.timeout(30_000) });
if (!listed.ok) {
    console.error(`GET /models: ${listed.status}`);
    process.exit(1);
}
const ids = new Set(((await listed.json()).data || []).map((m) => m.id));
for (const m of MODELS) console.log(`${ids.has(m) ? 'listed ' : 'MISSING'}  ${m}`);
console.log(`other claude/sonnet ids: ${[...ids].filter((i) => /sonnet/.test(i)).join(', ') || 'none'}`);

if (!process.argv.includes('--paid')) {
    console.log('Free check only. Add --paid for the billed calls.');
    process.exit(0);
}
for (const model of MODELS.filter((m) => ids.has(m))) {
    // Passes when: text arrives, [DONE] is seen and usage is reported.
    console.log(model, 'reply  ', JSON.stringify(await call(model, 512, 'Say hello in five words.')));
    // Passes when: completion tokens in usage are 32 or fewer, thinking included.
    console.log(model, 'cap 32 ', JSON.stringify(await call(model, 32, 'Count from one to two hundred in words.')));
}
console.log('disconnect', JSON.stringify(await call('gpt-6-luna', 512, 'Count from one to two hundred in words.', { cut: true })));
